#!/usr/bin/env bash
# AgentL 部署：质量门禁 → 基建(Terraform) → 镜像(Cloud Build) → 上线
# 用法: ./deploy.sh          # 全流程（门禁 + 基建 + 部署）
#       SKIP_TESTS=1 ./deploy.sh   # 跳过门禁（仅紧急回滚用,平时禁止）
#
# 部署参数不入库：
#   1. cp infra/terraform.tfvars.example infra/terraform.tfvars 并填入你的项目/域名/管理员
#   2. cp deploy.env.example deploy.env 并填入 PROJECT/REGION（与 tfvars 保持一致）
set -euo pipefail
cd "$(dirname "$0")"

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" && nvm use >/dev/null

# ---- 部署参数（gitignored 的 deploy.env，或直接用环境变量覆盖） ----
[ -f deploy.env ] && . ./deploy.env
: "${PROJECT:?请在 deploy.env 或环境变量中设置 PROJECT（GCP 项目 ID）}"
: "${REGION:?请在 deploy.env 或环境变量中设置 REGION（如 us-central1）}"
: "${TFSTATE_BUCKET:=${PROJECT}-tfstate}"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/agentl/agentl:$(git rev-parse --short HEAD)"

[ -f infra/terraform.tfvars ] ||
  { echo "缺 infra/terraform.tfvars（从 infra/terraform.tfvars.example 复制并填写）"; exit 1; }

if [ "${SKIP_TESTS:-0}" != "1" ]; then
  echo "==> 质量门禁: typecheck → lint → unit(+coverage)"
  npm run check
  echo "==> 质量门禁: build → e2e"
  npm run build
  npm run test:e2e
fi

echo "==> Terraform 基建"
gsutil ls -b "gs://${TFSTATE_BUCKET}" >/dev/null 2>&1 ||
  gsutil mb -p "$PROJECT" -l "$REGION" "gs://${TFSTATE_BUCKET}"
terraform -chdir=infra init -input=false -reconfigure \
  -backend-config="bucket=${TFSTATE_BUCKET}" -backend-config="prefix=agentl"
terraform -chdir=infra fmt -check
terraform -chdir=infra validate

echo "==> phase 1/3: Artifact Registry（镜像仓库先行）"
terraform -chdir=infra apply -auto-approve \
  -target=google_artifact_registry_repository.agentl -var image=placeholder

echo "==> 构建镜像 $IMAGE"
gcloud builds submit --project "$PROJECT" --tag "$IMAGE" --quiet .

echo "==> phase 2/3: 全量 apply（plan 需人工确认）"
terraform -chdir=infra apply -var image="$IMAGE"

echo "==> phase 3/3: 回填 IAP audience（应用层 JWT 校验用）"
AUD=$(terraform -chdir=infra output -raw iap_audience)
terraform -chdir=infra apply -auto-approve -var image="$IMAGE" -var iap_audience="$AUD"

echo "==> 完成"
terraform -chdir=infra output

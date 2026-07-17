variable "project_id" {
  description = "运行 AgentL 的 GCP 项目 ID"
  type        = string
}

variable "region" {
  description = "Cloud Run / Firestore / 桶所在区域"
  type        = string
  default     = "us-central1"
}

variable "domain" {
  description = "对外服务域名（如 l.example.com），托管证书与 URL map 使用"
  type        = string
}

# 可选：域名的 Cloud DNS zone。留空则跳过 A 记录，自行在 DNS 商处把域名指到 output 的 lb_ip
variable "dns_project_id" {
  description = "Cloud DNS zone 所在项目（可与运行项目不同）；留空 = 不自动建 A 记录"
  type        = string
  default     = ""
}

variable "dns_zone_name" {
  description = "Cloud DNS managed zone 名称；dns_project_id 非空时必填"
  type        = string
  default     = ""
}

variable "image" {
  description = "Cloud Run 镜像（deploy.sh 传入）"
  type        = string
}

variable "admin_member" {
  description = "IAP 放行的 admin 身份（如 user:admin@example.com）"
  type        = string
}

# 两段式 apply：首轮为空，terraform output iap_audience 后二轮回填（deploy.sh 自动处理）
variable "iap_audience" {
  type    = string
  default = ""
}

variable "max_instances" {
  type    = number
  default = 3
}

variable "report_schedule" {
  description = "每日报告 cron（默认早上 8 点）"
  type        = string
  default     = "0 8 * * *"
}

variable "report_time_zone" {
  description = "每日报告时区"
  type        = string
  default     = "Etc/UTC"
}

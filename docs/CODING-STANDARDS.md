# AgentL — 编码与测试规范

> 版本 v0.2 · 2026-07-16 · 本文件约束 AgentL 全部代码（含 Claude 自己写的每一行），CI 强制执行，不靠自觉。

---

## 0. 三条总原则

1. **可读性 > 聪明**：代码首先写给下一个读它的人（很可能是半年后的你或你的 AI 助手）。宁可多写三行直白的，不写一行炫技的。
2. **配置驱动，禁止魔法数**：任何可调参数（限流、预算、单价、模型 ID……）一律来自配置中心；代码里出现裸数字/裸字符串阈值即为 review 不通过。真正的常量集中在 `src/lib/constants.ts`。
3. **安全默认**：新代码默认按"输入不可信、租户必隔离、密钥不落盘"写，安全不是加分项而是及格线。

## 1. TypeScript 规范

| 规则 | 要求 |
|---|---|
| 编译选项 | `strict: true` + `noUncheckedIndexedAccess` + `noImplicitOverride`；`tsc --noEmit` 进 CI |
| `any` | 禁用。外部未知数据用 `unknown` + zod 收窄；确需逃生舱必须写注释说明原因 |
| 导出函数 | 显式标注返回类型（内部小函数可推断） |
| 命名 | 变量/函数 `camelCase`；类型/组件 `PascalCase`；真常量 `UPPER_SNAKE`；文件名 `kebab-case.ts` |
| 空值 | 用 `??` / 可选链，不用 `||` 兜底数值（`0` 是合法预算值的教训） |
| Lint/格式 | ESLint（`typescript-eslint` recommended-type-checked 档）+ Prettier；格式争议一律以工具输出为准，不进 review 讨论 |
| 依赖 | 最小化：能用平台/标准库不引包；新增依赖需在 PR 描述里写一句理由；lockfile 必须提交；CI 跑 `npm audit --audit-level=high` |

## 2. 分层与领域规则（本项目特有铁律）

```
app/(路由/UI) → lib/(领域逻辑) → store/(Firestore DAO)
```

1. **依赖只能向下**：`app` 不得直连 Firestore/Vertex；`store` 不得 import `app`。
2. **租户隔离在类型层面强制**：`tenantId` 使用 branded type（`type TenantId = string & { __brand: 'tenant' }`），只能由 `tenancy/` 模块从 slug 解析产生；所有 DAO 函数第一个参数必须是 `TenantId`——裸 string 传不进去，编译期就挡住越权代码。
3. **边界即校验**：每个 API route 的 body/query/params、每个上传文件，进门第一行就是 `schema.parse()`（zod）；schema 与前端共用同一份定义，单一事实源。
4. **配置消费必须走 `lib/config`** 的 `getEffectiveConfig()`，禁止任何模块自行读 Firestore 配置文档或缓存副本。
5. React 组件禁用 `dangerouslySetInnerHTML`；唯一豁免是 mermaid 渲染管线，且输出必须过 sanitize，豁免点集中在一个文件。

## 3. 错误处理与日志

- 自定义错误类分层：`AppError`（基类，含 `code`/`httpStatus`）→ `TenantSuspendedError`、`BudgetExhaustedError`、`RateLimitedError`、`ValidationError`……API 层统一捕获转成响应信封 `{ code, message, requestId }`；客户可见文案与内部错误分离（不向客户泄内部细节）。
- **禁止吞错**：`catch` 里要么处理、要么带上下文重新抛出、要么明确记录后降级；空 catch 块 review 一票否决。
- 结构化日志（JSON，Cloud Logging 原生解析）：每条带 `requestId`/`tenantId`/`convId`；**永不打印**对话正文、上传文件内容、slug 全文（只打前 6 位）。
- Fail fast：启动时校验必需环境变量与配置完整性，缺了就拒绝启动，不带病运行。

## 4. 安全编码清单（PR 自查）

- [ ] 无密钥/token 进代码或提交的 `.env`（`.env*` 全部 gitignore，模板用 `.env.example`）
- [ ] 新输入点有 zod 校验 + 长度上限
- [ ] 新查询/新 DAO 带 `TenantId` 参数且路径含租户前缀
- [ ] 文件/路径拼接用安全 API，不用字符串拼接
- [ ] 新增外部回显内容（模型输出、文件名等）在 UI 侧默认转义
- [ ] 涉及限流/预算的写路径保持"先扣后调"事务语义

## 5. Git 与协作

- **Conventional Commits**：`feat: / fix: / test: / refactor: / docs: / chore:`，一个 commit 一件事；正文写"为什么"而非"改了什么"。
- 分支：`feat/xxx`、`fix/xxx`；`main` 受保护，只接受 CI 全绿的 PR（solo 项目也走 PR，留下可追溯的变更单元）。
- 提交前本地跑 `npm run check`（= typecheck + lint + unit），与 CI 同一脚本，杜绝"我本地是好的"。

## 6. 测试规范（重点）

### 6.1 结构与心法

- **测试金字塔**：大量快速单测（纯函数、领域逻辑）→ 少量集成测（DAO × Firestore emulator）→ 关键旅程 e2e（Playwright）。倒金字塔（全靠 e2e）是事故信号。
- **AAA 结构**：Arrange / Act / Assert 三段分明，一个测试验证一个行为。
- **测行为不测实现**：断言"预算耗尽时请求被拒 + 返回 BUDGET_EXHAUSTED"，而不是"内部调用了某私有函数"；重构不应该弄红测试。
- 命名讲人话：`it('rejects the request when tenant daily budget is exhausted')`——测试名连起来读就是需求文档。

### 6.2 确定性（flaky 零容忍）

- 单测**禁真实网络、禁真实时钟、禁 sleep**：时间用 `vi.useFakeTimers()`，随机用注入的 RNG，Vertex 调用隔在 `llm/` 接口后面用 fake 实现。
- Firestore 用官方 emulator（集成测/e2e），每个用例独立命名空间，测试间零共享状态、可乱序并行。
- flaky 测试当 bug 修，不加 retry 掩盖。

### 6.3 覆盖率与门槛

| 范围 | 行覆盖率门槛 |
|---|---|
| 全局 | ≥ 80% |
| 核心安全模块：`metering/`（计量熔断）、`tenancy/`（隔离）、`config/`（参数中心）、上传校验 | ≥ 95% |

CI 卡关，低于门槛不可合并。覆盖率是下限不是目标——核心模块要求**用例覆盖需求表**：PRD 每条 P0 行为至少一个对应测试。

### 6.4 必测清单（与 PRD/架构文档对齐）

- 单测：USD 折算与单价表、三层熔断先扣后调、slug 生成熵与唯一性、TenantId 越权（IDOR）、配置合并 `override ?? default`、上传白名单+魔数、mermaid 渲染降级、提示词组装（system 与 user 通道分离）。
- e2e：客户全旅程（开链接→留名→提问→流式回答→mermaid 成图）、限流 429、入口回收后 404、上传全链路与坏类型拒绝、**设置中心改参数即时生效**、admin 审计留痕。
- **模型调用在 e2e 中走录制/mock 层**（不烧真钱、不引入网络抖动）；部署后另跑一小组真连 Vertex 的 smoke 用例。

### 6.5 Bugfix 纪律

每个 bug 修复必须先写复现测试（先红），再修（转绿），测试与修复同一个 PR——没有复现测试的 bugfix 不合并。

## 7. CI 质量门禁（顺序即流水线）

```
typecheck → lint → unit(+coverage 卡关) → build → e2e(emulator + mock LLM) → 允许合并/部署
```

`deploy.sh` 部署前强制执行同一条链；基建变更走 `terraform fmt -check` + `terraform validate` + `plan` 人工确认后 `apply`。

## 8. 注释与文档

- 注释解释 **why**（约束、取舍、坑），不复述代码在做什么；过期注释比没注释更糟，改代码同步改注释。
- 导出的公共函数写一行式 JSDoc（做什么 + 边界条件）。
- 重大技术取舍（为什么 Firestore 不是 SQL、为什么先扣后调）以轻量 ADR 形式追加到 `docs/adr/`，一个决定一个小文件，写清上下文与备选项。

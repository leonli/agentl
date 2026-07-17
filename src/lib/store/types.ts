import type { TenantId } from '../tenancy/tenant-id'
import type { TenantLimitOverrides } from '../config/schema'
import type { Usage } from '../metering/pricing'
import type { ConfigBackend } from '../config/service'

export type TenantStatus = 'active' | 'suspended' | 'revoked'

export interface Tenant {
  id: TenantId
  name: string
  slug: string
  status: TenantStatus
  /** 仅覆盖项；生效值 = effectiveLimits(globalConfig, limits) */
  limits: TenantLimitOverrides
  createdAt: string
  notes?: string
}

export interface Conversation {
  id: string
  userName: string
  userTeam?: string
  /** 首轮提问截断而来；列表展示用 */
  title?: string
  startedAt: string
  lastActiveAt: string
  turnCount: number
  costUsd: number
}

export interface Attachment {
  fileId: string
  name: string
  mime: string
  sizeBytes: number
  gcsPath: string
  sha256: string
}

export interface Source {
  title: string
  uri: string
}

export interface StoredMessage {
  id: string
  role: 'user' | 'model'
  content: string
  ts: string
  model?: string
  usage?: Usage
  costUsd?: number
  sources?: Source[]
  attachments?: Attachment[]
}

export interface DayUsage {
  /** 已结算成本 */
  costUsd: number
  /** 在途预扣（先扣后调中"扣"了还没"调"的部分） */
  reservedUsd: number
  inputTokens: number
  outputTokens: number
  requests: number
  throttled: number
  uploads: number
}

export const EMPTY_DAY_USAGE: DayUsage = {
  costUsd: 0,
  reservedUsd: 0,
  inputTokens: 0,
  outputTokens: 0,
  requests: 0,
  throttled: 0,
  uploads: 0,
}

export type ReserveRejection = 'global_budget' | 'tenant_budget' | 'rate_limit'
export type ReserveResult = { ok: true } | { ok: false; reason: ReserveRejection }

export interface ReserveArgs {
  tenantId: TenantId
  day: string
  minute: string
  estUsd: number
  globalBudgetUsd: number
  tenantBudgetUsd: number
  rpm: number
}

export interface SettleArgs {
  tenantId: TenantId
  day: string
  reservedUsd: number
  actualUsd: number
  usage: Usage
}

export interface AuditEntry {
  ts: string
  actor: string
  action: string
  target?: string
  before?: unknown
  after?: unknown
  dangerous?: boolean
}

export interface DailyReport {
  date: string
  markdown: string
  stats?: unknown
  createdAt: string
}

export interface TenantStore {
  create(input: { name: string; slug: string; notes?: string }): Promise<Tenant>
  getBySlug(slug: string): Promise<Tenant | null>
  getById(id: TenantId): Promise<Tenant | null>
  list(): Promise<Tenant[]>
  update(
    id: TenantId,
    patch: Partial<Pick<Tenant, 'name' | 'status' | 'notes' | 'limits'>>,
  ): Promise<Tenant>
  rotateSlug(id: TenantId, newSlug: string): Promise<Tenant>
}

export interface ConversationStore {
  create(
    tenantId: TenantId,
    input: { id: string; userName: string; userTeam?: string; at: string },
  ): Promise<Conversation>
  get(tenantId: TenantId, convId: string): Promise<Conversation | null>
  list(tenantId: TenantId, limit?: number): Promise<Conversation[]>
  /** C 端会话列表：同入口下用户只能看到自己名字的会话（PRD C2 隔离细化） */
  listByUser(tenantId: TenantId, userName: string, limit?: number): Promise<Conversation[]>
  recordTurn(
    tenantId: TenantId,
    convId: string,
    args: { costUsd: number; at: string; title?: string },
  ): Promise<void>
  /** admin 删除会话：连带全部消息；不存在时抛 NotFoundError */
  delete(tenantId: TenantId, convId: string): Promise<void>
}

export interface MessageStore {
  append(tenantId: TenantId, convId: string, message: StoredMessage): Promise<void>
  list(tenantId: TenantId, convId: string): Promise<StoredMessage[]>
}

export interface UsageStore {
  /** 事务性预扣：三层检查（全局$/租户$/RPM）通过才占额度。 */
  reserve(args: ReserveArgs): Promise<ReserveResult>
  /** 结算：退回预扣、记入实际成本与 token。 */
  settle(args: SettleArgs): Promise<void>
  recordThrottle(tenantId: TenantId, day: string): Promise<void>
  recordUpload(tenantId: TenantId, day: string): Promise<void>
  getGlobalDay(day: string): Promise<DayUsage>
  getTenantDay(tenantId: TenantId, day: string): Promise<DayUsage>
  /** 看板用：某日全部租户聚合。key 为租户 id 字符串。 */
  listTenantDays(day: string): Promise<Record<string, DayUsage>>
}

export interface AuditStore {
  append(entry: AuditEntry): Promise<void>
  list(limit?: number): Promise<AuditEntry[]>
}

export interface ReportStore {
  put(report: DailyReport): Promise<void>
  get(date: string): Promise<DailyReport | null>
  list(limit?: number): Promise<DailyReport[]>
}

export interface Store {
  tenants: TenantStore
  conversations: ConversationStore
  messages: MessageStore
  usage: UsageStore
  audit: AuditStore
  reports: ReportStore
  config: ConfigBackend
}

import { NotFoundError } from '../errors'
import { unsafeAsTenantId, type TenantId } from '../tenancy/tenant-id'
import type { GlobalConfig } from '../config/schema'
import {
  EMPTY_DAY_USAGE,
  type AuditEntry,
  type Conversation,
  type DailyReport,
  type DayUsage,
  type ReserveArgs,
  type ReserveResult,
  type SettleArgs,
  type Store,
  type StoredMessage,
  type Tenant,
} from './types'

/**
 * 全内存实现：单元测试 + 本地零依赖演示（AGENTL_STORE=memory）。
 * 与 Firestore 实现共享同一套一致性测试（tests/unit/store-contract）。
 */
export class MemoryStore implements Store {
  private tenantsById = new Map<string, Tenant>()
  private conversationsByTenant = new Map<string, Map<string, Conversation>>()
  private messagesByConv = new Map<string, StoredMessage[]>()
  private globalDays = new Map<string, DayUsage>()
  private tenantDays = new Map<string, DayUsage>()
  private minuteCounts = new Map<string, number>()
  private auditLog: AuditEntry[] = []
  private reportsByDate = new Map<string, DailyReport>()
  private globalConfig: GlobalConfig | null = null
  private configWatchers = new Set<(config: GlobalConfig) => void>()
  private tenantSeq = 0

  readonly tenants = {
    create: (input: { name: string; slug: string; notes?: string }): Promise<Tenant> => {
      const id = unsafeAsTenantId(`t${String(++this.tenantSeq).padStart(6, '0')}`)
      const tenant: Tenant = {
        id,
        name: input.name,
        slug: input.slug,
        status: 'active',
        limits: {},
        createdAt: new Date(0).toISOString(),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      }
      this.tenantsById.set(id, tenant)
      return Promise.resolve(tenant)
    },
    getBySlug: (slug: string): Promise<Tenant | null> =>
      Promise.resolve([...this.tenantsById.values()].find((t) => t.slug === slug) ?? null),
    getById: (id: TenantId): Promise<Tenant | null> =>
      Promise.resolve(this.tenantsById.get(id) ?? null),
    list: (): Promise<Tenant[]> => Promise.resolve([...this.tenantsById.values()]),
    update: (
      id: TenantId,
      patch: Partial<Pick<Tenant, 'name' | 'status' | 'notes' | 'limits'>>,
    ): Promise<Tenant> => {
      const tenant = this.tenantsById.get(id)
      if (!tenant) return Promise.reject(new NotFoundError(`tenant ${id}`))
      const next = { ...tenant, ...patch }
      this.tenantsById.set(id, next)
      return Promise.resolve(next)
    },
    rotateSlug: (id: TenantId, newSlug: string): Promise<Tenant> => {
      const tenant = this.tenantsById.get(id)
      if (!tenant) return Promise.reject(new NotFoundError(`tenant ${id}`))
      const next = { ...tenant, slug: newSlug }
      this.tenantsById.set(id, next)
      return Promise.resolve(next)
    },
  }

  readonly conversations = {
    create: (
      tenantId: TenantId,
      input: { id: string; userName: string; userTeam?: string; at: string },
    ): Promise<Conversation> => {
      const conv: Conversation = {
        id: input.id,
        userName: input.userName,
        startedAt: input.at,
        lastActiveAt: input.at,
        turnCount: 0,
        costUsd: 0,
        ...(input.userTeam !== undefined ? { userTeam: input.userTeam } : {}),
      }
      this.convMap(tenantId).set(input.id, conv)
      return Promise.resolve(conv)
    },
    get: (tenantId: TenantId, convId: string): Promise<Conversation | null> =>
      Promise.resolve(this.convMap(tenantId).get(convId) ?? null),
    list: (tenantId: TenantId, limit = 100): Promise<Conversation[]> =>
      Promise.resolve(
        [...this.convMap(tenantId).values()]
          .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
          .slice(0, limit),
      ),
    listByUser: (tenantId: TenantId, userName: string, limit = 50): Promise<Conversation[]> =>
      Promise.resolve(
        [...this.convMap(tenantId).values()]
          .filter((c) => c.userName === userName)
          .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
          .slice(0, limit),
      ),
    recordTurn: (
      tenantId: TenantId,
      convId: string,
      args: { costUsd: number; at: string; title?: string },
    ): Promise<void> => {
      const conv = this.convMap(tenantId).get(convId)
      if (!conv) return Promise.reject(new NotFoundError(`conversation ${convId}`))
      conv.turnCount += 1
      conv.costUsd += args.costUsd
      conv.lastActiveAt = args.at
      if (args.title !== undefined && conv.title === undefined) conv.title = args.title
      return Promise.resolve()
    },
    delete: (tenantId: TenantId, convId: string): Promise<void> => {
      if (!this.convMap(tenantId).delete(convId))
        return Promise.reject(new NotFoundError(`conversation ${convId}`))
      this.messagesByConv.delete(`${tenantId}/${convId}`)
      return Promise.resolve()
    },
  }

  readonly messages = {
    append: (tenantId: TenantId, convId: string, message: StoredMessage): Promise<void> => {
      if (!this.convMap(tenantId).has(convId))
        return Promise.reject(new NotFoundError(`conversation ${convId}`))
      const key = `${tenantId}/${convId}`
      const list = this.messagesByConv.get(key) ?? []
      list.push(message)
      this.messagesByConv.set(key, list)
      return Promise.resolve()
    },
    list: (tenantId: TenantId, convId: string): Promise<StoredMessage[]> => {
      // 租户前缀是 key 的一部分：拿别人的 convId 也读不到（IDOR 防线在存储层复刻）
      if (!this.convMap(tenantId).has(convId))
        return Promise.reject(new NotFoundError(`conversation ${convId}`))
      return Promise.resolve([...(this.messagesByConv.get(`${tenantId}/${convId}`) ?? [])])
    },
  }

  readonly usage = {
    reserve: (args: ReserveArgs): Promise<ReserveResult> => {
      const global = this.day(this.globalDays, args.day)
      const tenant = this.day(this.tenantDays, `${args.day}/${args.tenantId}`)
      const minuteKey = `${args.tenantId}/${args.minute}`
      const minuteCount = this.minuteCounts.get(minuteKey) ?? 0

      if (global.costUsd + global.reservedUsd + args.estUsd > args.globalBudgetUsd)
        return Promise.resolve({ ok: false, reason: 'global_budget' })
      if (tenant.costUsd + tenant.reservedUsd + args.estUsd > args.tenantBudgetUsd)
        return Promise.resolve({ ok: false, reason: 'tenant_budget' })
      if (minuteCount + 1 > args.rpm) return Promise.resolve({ ok: false, reason: 'rate_limit' })

      global.reservedUsd += args.estUsd
      tenant.reservedUsd += args.estUsd
      global.requests += 1
      tenant.requests += 1
      this.minuteCounts.set(minuteKey, minuteCount + 1)
      return Promise.resolve({ ok: true })
    },
    settle: (args: SettleArgs): Promise<void> => {
      for (const bucket of [
        this.day(this.globalDays, args.day),
        this.day(this.tenantDays, `${args.day}/${args.tenantId}`),
      ]) {
        bucket.reservedUsd = Math.max(0, bucket.reservedUsd - args.reservedUsd)
        bucket.costUsd += args.actualUsd
        bucket.inputTokens += args.usage.inputTokens
        bucket.outputTokens += args.usage.outputTokens
      }
      return Promise.resolve()
    },
    recordThrottle: (tenantId: TenantId, day: string): Promise<void> => {
      this.day(this.globalDays, day).throttled += 1
      this.day(this.tenantDays, `${day}/${tenantId}`).throttled += 1
      return Promise.resolve()
    },
    recordUpload: (tenantId: TenantId, day: string): Promise<void> => {
      this.day(this.globalDays, day).uploads += 1
      this.day(this.tenantDays, `${day}/${tenantId}`).uploads += 1
      return Promise.resolve()
    },
    getGlobalDay: (day: string): Promise<DayUsage> =>
      Promise.resolve({ ...this.day(this.globalDays, day) }),
    getTenantDay: (tenantId: TenantId, day: string): Promise<DayUsage> =>
      Promise.resolve({ ...this.day(this.tenantDays, `${day}/${tenantId}`) }),
    listTenantDays: (day: string): Promise<Record<string, DayUsage>> => {
      const out: Record<string, DayUsage> = {}
      const prefix = `${day}/`
      for (const [key, value] of this.tenantDays) {
        if (key.startsWith(prefix)) out[key.slice(prefix.length)] = { ...value }
      }
      return Promise.resolve(out)
    },
  }

  readonly audit = {
    append: (entry: AuditEntry): Promise<void> => {
      this.auditLog.push(entry)
      return Promise.resolve()
    },
    list: (limit = 100): Promise<AuditEntry[]> =>
      Promise.resolve([...this.auditLog].reverse().slice(0, limit)),
  }

  readonly reports = {
    put: (report: DailyReport): Promise<void> => {
      this.reportsByDate.set(report.date, report)
      return Promise.resolve()
    },
    get: (date: string): Promise<DailyReport | null> =>
      Promise.resolve(this.reportsByDate.get(date) ?? null),
    list: (limit = 30): Promise<DailyReport[]> =>
      Promise.resolve(
        [...this.reportsByDate.values()]
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, limit),
      ),
  }

  readonly config = {
    loadGlobalConfig: (): Promise<GlobalConfig | null> => Promise.resolve(this.globalConfig),
    saveGlobalConfig: (config: GlobalConfig): Promise<void> => {
      this.globalConfig = config
      for (const watcher of this.configWatchers) watcher(config)
      return Promise.resolve()
    },
    watchGlobalConfig: (onChange: (config: GlobalConfig) => void): (() => void) => {
      this.configWatchers.add(onChange)
      return () => this.configWatchers.delete(onChange)
    },
  }

  private convMap(tenantId: TenantId): Map<string, Conversation> {
    let map = this.conversationsByTenant.get(tenantId)
    if (!map) {
      map = new Map()
      this.conversationsByTenant.set(tenantId, map)
    }
    return map
  }

  private day(map: Map<string, DayUsage>, key: string): DayUsage {
    let usage = map.get(key)
    if (!usage) {
      usage = { ...EMPTY_DAY_USAGE }
      map.set(key, usage)
    }
    return usage
  }
}

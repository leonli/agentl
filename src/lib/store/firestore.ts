import { FieldValue, Firestore, type DocumentReference } from '@google-cloud/firestore'
import { NotFoundError } from '../errors'
import { unsafeAsTenantId, type TenantId } from '../tenancy/tenant-id'
import { GlobalConfigSchema, type GlobalConfig } from '../config/schema'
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
 * Firestore 实现（架构文档 §3 数据模型）。
 * 隔离铁律：一切租户数据路径以 tenants/{tenantId} 为前缀；
 * 本文件是唯一直接接触 Firestore 的模块。
 * 覆盖率豁免（vitest exclude）：由 e2e（emulator）与部署冒烟覆盖。
 */
export class FirestoreStore implements Store {
  constructor(private readonly db: Firestore) {}

  static create(projectId: string, databaseId: string): FirestoreStore {
    return new FirestoreStore(
      new Firestore({ projectId, databaseId, ignoreUndefinedProperties: true }),
    )
  }

  private tenantDoc(id: TenantId): DocumentReference {
    return this.db.collection('tenants').doc(id)
  }

  private convDoc(tenantId: TenantId, convId: string): DocumentReference {
    return this.tenantDoc(tenantId).collection('conversations').doc(convId)
  }

  private globalDayDoc(day: string): DocumentReference {
    return this.db.collection('usage_daily').doc(day)
  }

  private tenantDayDoc(day: string, tenantId: TenantId): DocumentReference {
    return this.globalDayDoc(day).collection('tenants').doc(tenantId)
  }

  private rpmDoc(tenantId: TenantId, minute: string): DocumentReference {
    return this.db.collection('usage_rpm').doc(`${tenantId}_${minute.replace(/[:T]/g, '')}`)
  }

  readonly tenants = {
    create: async (input: { name: string; slug: string; notes?: string }): Promise<Tenant> => {
      const ref = this.db.collection('tenants').doc()
      const tenant: Tenant = {
        id: unsafeAsTenantId(ref.id),
        name: input.name,
        slug: input.slug,
        status: 'active',
        limits: {},
        createdAt: new Date().toISOString(),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      }
      const { id: _id, ...data } = tenant
      await ref.set(data)
      return tenant
    },
    getBySlug: async (slug: string): Promise<Tenant | null> => {
      const snap = await this.db.collection('tenants').where('slug', '==', slug).limit(1).get()
      const doc = snap.docs[0]
      return doc ? this.toTenant(doc.id, doc.data()) : null
    },
    getById: async (id: TenantId): Promise<Tenant | null> => {
      const doc = await this.tenantDoc(id).get()
      return doc.exists ? this.toTenant(doc.id, doc.data() ?? {}) : null
    },
    list: async (): Promise<Tenant[]> => {
      const snap = await this.db.collection('tenants').orderBy('createdAt', 'desc').get()
      return snap.docs.map((doc) => this.toTenant(doc.id, doc.data()))
    },
    update: async (
      id: TenantId,
      patch: Partial<Pick<Tenant, 'name' | 'status' | 'notes' | 'limits'>>,
    ): Promise<Tenant> => {
      await this.tenantDoc(id).set(patch, { merge: true })
      const updated = await this.tenants.getById(id)
      if (!updated) throw new NotFoundError(`tenant ${id}`)
      return updated
    },
    rotateSlug: async (id: TenantId, newSlug: string): Promise<Tenant> => {
      await this.tenantDoc(id).update({ slug: newSlug })
      const updated = await this.tenants.getById(id)
      if (!updated) throw new NotFoundError(`tenant ${id}`)
      return updated
    },
  }

  readonly conversations = {
    create: async (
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
      const { id: _id, ...data } = conv
      await this.convDoc(tenantId, input.id).set(data)
      return conv
    },
    get: async (tenantId: TenantId, convId: string): Promise<Conversation | null> => {
      const doc = await this.convDoc(tenantId, convId).get()
      if (!doc.exists) return null
      return { id: doc.id, ...(doc.data() as Omit<Conversation, 'id'>) }
    },
    list: async (tenantId: TenantId, limit = 100): Promise<Conversation[]> => {
      const snap = await this.tenantDoc(tenantId)
        .collection('conversations')
        .orderBy('lastActiveAt', 'desc')
        .limit(limit)
        .get()
      return snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<Conversation, 'id'>) }))
    },
    listByUser: async (
      tenantId: TenantId,
      userName: string,
      limit = 50,
    ): Promise<Conversation[]> => {
      // 复合索引 (userName ASC, lastActiveAt DESC) 由 terraform 管理
      const snap = await this.tenantDoc(tenantId)
        .collection('conversations')
        .where('userName', '==', userName)
        .orderBy('lastActiveAt', 'desc')
        .limit(limit)
        .get()
      return snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<Conversation, 'id'>) }))
    },
    recordTurn: async (
      tenantId: TenantId,
      convId: string,
      args: { costUsd: number; at: string; title?: string },
    ): Promise<void> => {
      await this.convDoc(tenantId, convId).update({
        turnCount: FieldValue.increment(1),
        costUsd: FieldValue.increment(args.costUsd),
        lastActiveAt: args.at,
        // title 只写首值（后续轮次不带 title）
        ...(args.title !== undefined ? { title: args.title } : {}),
      })
    },
    delete: async (tenantId: TenantId, convId: string): Promise<void> => {
      const ref = this.convDoc(tenantId, convId)
      const doc = await ref.get()
      if (!doc.exists) throw new NotFoundError(`conversation ${convId}`)
      // 递归删除：会话文档 + messages 子集合
      await this.db.recursiveDelete(ref)
    },
  }

  readonly messages = {
    append: async (tenantId: TenantId, convId: string, message: StoredMessage): Promise<void> => {
      const { id, ...data } = message
      await this.convDoc(tenantId, convId).collection('messages').doc(id).set(data)
    },
    list: async (tenantId: TenantId, convId: string): Promise<StoredMessage[]> => {
      // 归属校验：对话必须存在于该租户路径下（IDOR 防线）
      const conv = await this.convDoc(tenantId, convId).get()
      if (!conv.exists) throw new NotFoundError(`conversation ${convId}`)
      const snap = await this.convDoc(tenantId, convId)
        .collection('messages')
        .orderBy('ts', 'asc')
        .get()
      return snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<StoredMessage, 'id'>) }))
    },
  }

  readonly usage = {
    reserve: async (args: ReserveArgs): Promise<ReserveResult> => {
      const globalRef = this.globalDayDoc(args.day)
      const tenantRef = this.tenantDayDoc(args.day, args.tenantId)
      const rpmRef = this.rpmDoc(args.tenantId, args.minute)

      return this.db.runTransaction(async (tx): Promise<ReserveResult> => {
        const [globalSnap, tenantSnap, rpmSnap] = await Promise.all([
          tx.get(globalRef),
          tx.get(tenantRef),
          tx.get(rpmRef),
        ])
        const global = { ...EMPTY_DAY_USAGE, ...globalSnap.data() }
        const tenant = { ...EMPTY_DAY_USAGE, ...tenantSnap.data() }
        const minuteCount = (rpmSnap.data()?.count as number | undefined) ?? 0

        if (global.costUsd + global.reservedUsd + args.estUsd > args.globalBudgetUsd)
          return { ok: false, reason: 'global_budget' }
        if (tenant.costUsd + tenant.reservedUsd + args.estUsd > args.tenantBudgetUsd)
          return { ok: false, reason: 'tenant_budget' }
        if (minuteCount + 1 > args.rpm) return { ok: false, reason: 'rate_limit' }

        tx.set(
          globalRef,
          { reservedUsd: FieldValue.increment(args.estUsd), requests: FieldValue.increment(1) },
          { merge: true },
        )
        tx.set(
          tenantRef,
          { reservedUsd: FieldValue.increment(args.estUsd), requests: FieldValue.increment(1) },
          { merge: true },
        )
        // expireAt: Firestore TTL 策略清理分钟级碎片文档
        tx.set(
          rpmRef,
          {
            count: FieldValue.increment(1),
            expireAt: new Date(Date.now() + 2 * 60 * 1000),
          },
          { merge: true },
        )
        return { ok: true }
      })
    },
    settle: async (args: SettleArgs): Promise<void> => {
      const update = {
        reservedUsd: FieldValue.increment(-args.reservedUsd),
        costUsd: FieldValue.increment(args.actualUsd),
        inputTokens: FieldValue.increment(args.usage.inputTokens),
        outputTokens: FieldValue.increment(args.usage.outputTokens),
      }
      const batch = this.db.batch()
      batch.set(this.globalDayDoc(args.day), update, { merge: true })
      batch.set(this.tenantDayDoc(args.day, args.tenantId), update, { merge: true })
      await batch.commit()
    },
    recordThrottle: async (tenantId: TenantId, day: string): Promise<void> => {
      const update = { throttled: FieldValue.increment(1) }
      const batch = this.db.batch()
      batch.set(this.globalDayDoc(day), update, { merge: true })
      batch.set(this.tenantDayDoc(day, tenantId), update, { merge: true })
      await batch.commit()
    },
    recordUpload: async (tenantId: TenantId, day: string): Promise<void> => {
      const update = { uploads: FieldValue.increment(1) }
      const batch = this.db.batch()
      batch.set(this.globalDayDoc(day), update, { merge: true })
      batch.set(this.tenantDayDoc(day, tenantId), update, { merge: true })
      await batch.commit()
    },
    getGlobalDay: async (day: string): Promise<DayUsage> => {
      const doc = await this.globalDayDoc(day).get()
      return { ...EMPTY_DAY_USAGE, ...doc.data() }
    },
    getTenantDay: async (tenantId: TenantId, day: string): Promise<DayUsage> => {
      const doc = await this.tenantDayDoc(day, tenantId).get()
      return { ...EMPTY_DAY_USAGE, ...doc.data() }
    },
    listTenantDays: async (day: string): Promise<Record<string, DayUsage>> => {
      const snap = await this.globalDayDoc(day).collection('tenants').get()
      const out: Record<string, DayUsage> = {}
      for (const doc of snap.docs) out[doc.id] = { ...EMPTY_DAY_USAGE, ...doc.data() }
      return out
    },
  }

  readonly audit = {
    append: async (entry: AuditEntry): Promise<void> => {
      await this.db.collection('audit_logs').add(entry)
    },
    list: async (limit = 100): Promise<AuditEntry[]> => {
      const snap = await this.db
        .collection('audit_logs')
        .orderBy('ts', 'desc')
        .limit(limit)
        .get()
      return snap.docs.map((doc) => doc.data() as AuditEntry)
    },
  }

  readonly reports = {
    put: async (report: DailyReport): Promise<void> => {
      const { date, ...data } = report
      await this.db.collection('reports').doc(date).set(data)
    },
    get: async (date: string): Promise<DailyReport | null> => {
      const doc = await this.db.collection('reports').doc(date).get()
      return doc.exists ? { date: doc.id, ...(doc.data() as Omit<DailyReport, 'date'>) } : null
    },
    list: async (limit = 30): Promise<DailyReport[]> => {
      const snap = await this.db
        .collection('reports')
        .orderBy('createdAt', 'desc')
        .limit(limit)
        .get()
      return snap.docs.map((doc) => ({ date: doc.id, ...(doc.data() as Omit<DailyReport, 'date'>) }))
    },
  }

  readonly config = {
    loadGlobalConfig: async (): Promise<GlobalConfig | null> => {
      const doc = await this.db.collection('config').doc('global').get()
      if (!doc.exists) return null
      return GlobalConfigSchema.parse(doc.data())
    },
    saveGlobalConfig: async (config: GlobalConfig): Promise<void> => {
      await this.db.collection('config').doc('global').set(config)
    },
    watchGlobalConfig: (onChange: (config: GlobalConfig) => void): (() => void) => {
      return this.db
        .collection('config')
        .doc('global')
        .onSnapshot(
          (doc) => {
            if (!doc.exists) return
            const parsed = GlobalConfigSchema.safeParse(doc.data())
            if (parsed.success) onChange(parsed.data)
            else console.error('config watch: invalid config in Firestore ignored')
          },
          (err) => console.error(`config watch error: ${err.message}`),
        )
    },
  }

  private toTenant(id: string, data: FirebaseFirestore.DocumentData): Tenant {
    return {
      id: unsafeAsTenantId(id),
      name: data.name as string,
      slug: data.slug as string,
      status: data.status as Tenant['status'],
      limits: (data.limits ?? {}) as Tenant['limits'],
      createdAt: data.createdAt as string,
      ...(data.notes !== undefined ? { notes: data.notes as string } : {}),
    }
  }
}

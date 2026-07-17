import {
  GlobalBudgetExhaustedError,
  RateLimitedError,
  TenantBudgetExhaustedError,
} from '../errors'
import type { ConfigService } from '../config/service'
import { effectiveLimits } from '../config/schema'
import type { Tenant, UsageStore } from '../store/types'
import { costUsd, dayKey, estimateReserveUsd, minuteKey, type Usage } from './pricing'

export interface Reservation {
  day: string
  reservedUsd: number
}

/**
 * 三层熔断（PRD §3.3），先扣后调：
 * reserve() 在调模型前按最坏情况预占额度（事务内三层检查），
 * settle() 在拿到真实 usage 后退回差额、记入实际成本。
 */
export class BudgetGuard {
  constructor(
    private readonly usage: UsageStore,
    private readonly config: ConfigService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async reserve(tenant: Tenant, inputChars: number): Promise<Reservation> {
    const cfg = this.config.get()
    const limits = effectiveLimits(cfg, tenant.limits)
    const at = this.now()
    const day = dayKey(at, cfg.budgetTimezone)
    const estUsd = estimateReserveUsd(inputChars, cfg)

    const result = await this.usage.reserve({
      tenantId: tenant.id,
      day,
      minute: minuteKey(at),
      estUsd,
      globalBudgetUsd: cfg.globalDailyBudgetUsd,
      tenantBudgetUsd: limits.dailyUsd,
      rpm: limits.rpm,
    })

    if (!result.ok) {
      await this.usage.recordThrottle(tenant.id, day)
      switch (result.reason) {
        case 'global_budget':
          throw new GlobalBudgetExhaustedError()
        case 'tenant_budget':
          throw new TenantBudgetExhaustedError()
        case 'rate_limit':
          throw new RateLimitedError()
      }
    }
    return { day, reservedUsd: estUsd }
  }

  /** 结算并返回本次实际成本（USD）。模型调用失败时以 ZERO_USAGE 结算 = 全额退回。 */
  async settle(tenant: Tenant, reservation: Reservation, usage: Usage): Promise<number> {
    const actualUsd = costUsd(usage, this.config.get().pricing)
    await this.usage.settle({
      tenantId: tenant.id,
      day: reservation.day,
      reservedUsd: reservation.reservedUsd,
      actualUsd,
      usage,
    })
    return actualUsd
  }
}

import { describe, expect, it } from 'vitest'
import {
  GlobalBudgetExhaustedError,
  RateLimitedError,
  TenantBudgetExhaustedError,
} from '@/lib/errors'
import { ZERO_USAGE } from '@/lib/metering/pricing'
import { makeHarness, makeTenant } from './helpers'

describe('BudgetGuard (三层熔断, 先扣后调)', () => {
  it('reserves then settles: reserved is refunded and actual cost recorded', async () => {
    const h = await makeHarness()
    const { tenant } = await makeTenant(h)

    const reservation = await h.guard.reserve(tenant, 3000)
    expect(reservation.reservedUsd).toBeGreaterThan(0)

    let day = await h.store.usage.getTenantDay(tenant.id, reservation.day)
    expect(day.reservedUsd).toBeCloseTo(reservation.reservedUsd, 6)

    const actual = await h.guard.settle(tenant, reservation, {
      inputTokens: 1000,
      outputTokens: 200,
      cachedInputTokens: 0,
      searchQueries: 1,
    })
    day = await h.store.usage.getTenantDay(tenant.id, reservation.day)
    expect(day.reservedUsd).toBeCloseTo(0, 6)
    expect(day.costUsd).toBeCloseTo(actual, 6)
    expect(day.inputTokens).toBe(1000)
    expect(day.outputTokens).toBe(200)
  })

  it('settling with ZERO_USAGE fully refunds (模型调用失败不扣钱)', async () => {
    const h = await makeHarness()
    const { tenant } = await makeTenant(h)
    const reservation = await h.guard.reserve(tenant, 3000)
    const actual = await h.guard.settle(tenant, reservation, ZERO_USAGE)
    expect(actual).toBe(0)
    const day = await h.store.usage.getTenantDay(tenant.id, reservation.day)
    expect(day.reservedUsd).toBeCloseTo(0, 6)
    expect(day.costUsd).toBe(0)
  })

  it('rejects when tenant daily budget is exhausted (第2层)', async () => {
    const h = await makeHarness()
    const { tenant: created } = await makeTenant(h)
    const tenant = await h.store.tenants.update(created.id, { limits: { dailyUsd: 0.01 } })
    await expect(h.guard.reserve(tenant, 3000)).rejects.toBeInstanceOf(TenantBudgetExhaustedError)
    const day = await h.store.usage.getTenantDay(tenant.id, '2026-07-16')
    expect(day.throttled).toBe(1)
  })

  it('rejects when global daily budget is exhausted (第1层, 全租户共享)', async () => {
    const h = await makeHarness()
    await h.config.update({ globalDailyBudgetUsd: 0.01 })
    const { tenant } = await makeTenant(h)
    await expect(h.guard.reserve(tenant, 3000)).rejects.toBeInstanceOf(GlobalBudgetExhaustedError)
  })

  it('rejects when per-minute request count exceeds rpm (第3层)', async () => {
    const h = await makeHarness()
    await h.config.update({
      tenantDefaults: { dailyUsd: 100, rpm: 1, maxMsgChars: 8000, uploadsPerDay: 20, maxFileMb: 10 },
    })
    const { tenant } = await makeTenant(h)
    await h.guard.reserve(tenant, 10)
    await expect(h.guard.reserve(tenant, 10)).rejects.toBeInstanceOf(RateLimitedError)
  })

  it('rpm window resets on the next minute', async () => {
    const h = await makeHarness()
    await h.config.update({
      tenantDefaults: { dailyUsd: 100, rpm: 1, maxMsgChars: 8000, uploadsPerDay: 20, maxFileMb: 10 },
    })
    const { tenant } = await makeTenant(h)
    await h.guard.reserve(tenant, 10)
    h.clock.now = new Date(h.clock.now.getTime() + 60_000)
    await expect(h.guard.reserve(tenant, 10)).resolves.toBeTruthy()
  })

  it('tenant limit override beats global default (设置中心三级作用域)', async () => {
    const h = await makeHarness()
    const { tenant: created } = await makeTenant(h)
    // 全局默认 $10 花不完，但该租户被单独调低
    const tenant = await h.store.tenants.update(created.id, { limits: { dailyUsd: 0.02 } })
    await expect(h.guard.reserve(tenant, 3000)).rejects.toBeInstanceOf(TenantBudgetExhaustedError)
  })
})

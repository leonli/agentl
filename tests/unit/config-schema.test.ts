import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GLOBAL_CONFIG,
  GlobalConfigSchema,
  TenantLimitOverridesSchema,
  effectiveLimits,
} from '@/lib/config/schema'

describe('config schema', () => {
  it('accepts the shipped defaults (PRD §3.5 参数清单)', () => {
    expect(() => GlobalConfigSchema.parse(DEFAULT_GLOBAL_CONFIG)).not.toThrow()
    expect(DEFAULT_GLOBAL_CONFIG.globalDailyBudgetUsd).toBe(50)
    expect(DEFAULT_GLOBAL_CONFIG.tenantDefaults.dailyUsd).toBe(10)
  })

  it.each([
    ['negative budget', { globalDailyBudgetUsd: -1 }],
    ['zero budget', { globalDailyBudgetUsd: 0 }],
    ['rpm zero', { tenantDefaults: { ...DEFAULT_GLOBAL_CONFIG.tenantDefaults, rpm: 0 } }],
    ['rpm above cap', { tenantDefaults: { ...DEFAULT_GLOBAL_CONFIG.tenantDefaults, rpm: 601 } }],
    ['bad prompt version', { promptVersion: 'latest' }],
    ['unknown key rejected by strict', { hackerField: true }],
  ])('rejects invalid config: %s', (_label, patch) => {
    expect(() => GlobalConfigSchema.parse({ ...DEFAULT_GLOBAL_CONFIG, ...patch })).toThrow()
  })

  it('rejects unknown keys in tenant overrides', () => {
    expect(() => TenantLimitOverridesSchema.parse({ dailyUsd: 5, extra: 1 })).toThrow()
  })

  describe('effectiveLimits (三级作用域合并)', () => {
    it('returns global defaults when tenant has no overrides', () => {
      expect(effectiveLimits(DEFAULT_GLOBAL_CONFIG, undefined)).toEqual(
        DEFAULT_GLOBAL_CONFIG.tenantDefaults,
      )
      expect(effectiveLimits(DEFAULT_GLOBAL_CONFIG, {})).toEqual(
        DEFAULT_GLOBAL_CONFIG.tenantDefaults,
      )
    })

    it('applies partial overrides field by field', () => {
      const limits = effectiveLimits(DEFAULT_GLOBAL_CONFIG, { dailyUsd: 25, rpm: 3 })
      expect(limits.dailyUsd).toBe(25)
      expect(limits.rpm).toBe(3)
      expect(limits.maxMsgChars).toBe(DEFAULT_GLOBAL_CONFIG.tenantDefaults.maxMsgChars)
      expect(limits.uploadsPerDay).toBe(DEFAULT_GLOBAL_CONFIG.tenantDefaults.uploadsPerDay)
    })
  })
})

import { describe, expect, it } from 'vitest'
import { DEFAULT_GLOBAL_CONFIG } from '@/lib/config/schema'
import { costUsd, dayKey, estimateReserveUsd, minuteKey, roundUsd } from '@/lib/metering/pricing'

const pricing = DEFAULT_GLOBAL_CONFIG.pricing // 1.5 / 9 / 0.15 / $35 每千次搜索

describe('costUsd (usage × 单价表 → USD)', () => {
  it('computes plain input+output cost', () => {
    const usd = costUsd(
      { inputTokens: 1_000_000, outputTokens: 100_000, cachedInputTokens: 0, searchQueries: 0 },
      pricing,
    )
    expect(usd).toBeCloseTo(1.5 + 0.9, 6)
  })

  it('bills cached input tokens at cached rate, not full rate', () => {
    const usd = costUsd(
      {
        inputTokens: 1_000_000,
        outputTokens: 0,
        cachedInputTokens: 1_000_000, // 全部命中缓存
        searchQueries: 0,
      },
      pricing,
    )
    expect(usd).toBeCloseTo(0.15, 6)
  })

  it('adds per-query search grounding cost', () => {
    const usd = costUsd(
      { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, searchQueries: 2 },
      pricing,
    )
    expect(usd).toBeCloseTo((2 * 35) / 1000, 6)
  })

  it('rounds to 6 decimals (审计一致性)', () => {
    expect(roundUsd(0.1234567)).toBe(0.123457)
  })
})

describe('estimateReserveUsd (先扣后调的最坏情况预扣)', () => {
  it('always covers the eventual actual cost for same-size input', () => {
    const est = estimateReserveUsd(3000, DEFAULT_GLOBAL_CONFIG)
    const worstActual = costUsd(
      {
        inputTokens: 1000, // 3000 chars / 3
        outputTokens: DEFAULT_GLOBAL_CONFIG.maxOutputTokens,
        cachedInputTokens: 0,
        searchQueries: 1,
      },
      pricing,
    )
    expect(est).toBeGreaterThanOrEqual(worstActual)
  })
})

describe('dayKey (预算日按配置时区切)', () => {
  it('UTC 晚上 = 新加坡第二天 (跨日边界正确)', () => {
    const now = new Date('2026-07-16T17:30:00Z') // SGT 01:30 (+1d)
    expect(dayKey(now, 'UTC')).toBe('2026-07-16')
    expect(dayKey(now, 'Asia/Singapore')).toBe('2026-07-17')
  })
})

describe('minuteKey', () => {
  it('is minute-granular UTC', () => {
    expect(minuteKey(new Date('2026-07-16T03:04:59.999Z'))).toBe('2026-07-16T03:04')
  })
})

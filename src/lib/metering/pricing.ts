import { CHARS_PER_TOKEN_ESTIMATE, USD_ROUNDING_DECIMALS } from '../constants'
import type { GlobalConfig, Pricing } from '../config/schema'

/** 一次模型调用的用量（来自 Vertex usageMetadata + grounding 计数）。 */
export interface Usage {
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  searchQueries: number
}

export const ZERO_USAGE: Usage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  searchQueries: 0,
}

export function roundUsd(value: number): number {
  const factor = 10 ** USD_ROUNDING_DECIMALS
  return Math.round(value * factor) / factor
}

/** usage × 单价表 → USD。系统内一律 USD 计量（换模型只改单价配置）。 */
export function costUsd(usage: Usage, pricing: Pricing): number {
  const uncachedInput = Math.max(0, usage.inputTokens - usage.cachedInputTokens)
  return roundUsd(
    (uncachedInput * pricing.inputPerM +
      usage.cachedInputTokens * pricing.cachedInputPerM +
      usage.outputTokens * pricing.outputPerM) /
      1_000_000 +
      (usage.searchQueries * pricing.searchPerK) / 1000,
  )
}

/**
 * 先扣后调的"预扣"金额：按最坏情况估算（全部 maxOutputTokens 输出 + 估算输入 + 1 次搜索）。
 * 宁可多扣（结算时退回差额），不可少扣被并发打穿。
 */
export function estimateReserveUsd(inputChars: number, config: GlobalConfig): number {
  const estInputTokens = Math.ceil(inputChars / CHARS_PER_TOKEN_ESTIMATE)
  return costUsd(
    {
      inputTokens: estInputTokens,
      outputTokens: config.maxOutputTokens,
      cachedInputTokens: 0,
      searchQueries: 1,
    },
    config.pricing,
  )
}

/** 预算日 key：按配置时区（默认 Asia/Singapore）切日。 */
export function dayKey(now: Date, timeZone: string): string {
  // en-CA locale 输出 YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now)
}

/** RPM 窗口 key：UTC 分钟粒度即可（限速不需要时区语义）。 */
export function minuteKey(now: Date): string {
  return now.toISOString().slice(0, 16) // YYYY-MM-DDTHH:mm
}

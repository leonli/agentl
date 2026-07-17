import { z } from 'zod'

/**
 * 参数设置中心的唯一 schema 定义（PRD §3.5）。
 * Admin UI 前端与服务端共用本文件做校验 —— 单一事实源。
 */

export const PricingSchema = z
  .object({
    /** $/1M input tokens */
    inputPerM: z.number().min(0).max(1000),
    /** $/1M output tokens */
    outputPerM: z.number().min(0).max(1000),
    /** $/1M cached input tokens */
    cachedInputPerM: z.number().min(0).max(1000),
    /** $/1K grounding search queries */
    searchPerK: z.number().min(0).max(1000),
  })
  .strict()

export const TenantLimitsSchema = z
  .object({
    dailyUsd: z.number().gt(0).max(1000),
    rpm: z.number().int().min(1).max(600),
    maxMsgChars: z.number().int().min(100).max(100_000),
    uploadsPerDay: z.number().int().min(0).max(500),
    maxFileMb: z.number().gt(0).max(50),
  })
  .strict()

/** 每租户覆盖值：全部可选，缺省字段继承全局租户默认。 */
export const TenantLimitOverridesSchema = TenantLimitsSchema.partial()

export const GlobalConfigSchema = z
  .object({
    modelId: z.string().min(1).max(120),
    promptVersion: z.string().regex(/^v\d+$/, 'promptVersion 形如 v1'),
    maxOutputTokens: z.number().int().min(256).max(65_536),
    pricing: PricingSchema,
    globalDailyBudgetUsd: z.number().gt(0).max(10_000),
    budgetTimezone: z.string().min(1),
    tenantDefaults: TenantLimitsSchema,
    reportHourLocal: z.number().int().min(0).max(23),
  })
  .strict()

export type Pricing = z.infer<typeof PricingSchema>
export type TenantLimits = z.infer<typeof TenantLimitsSchema>
export type TenantLimitOverrides = z.infer<typeof TenantLimitOverridesSchema>
export type GlobalConfig = z.infer<typeof GlobalConfigSchema>

/** 默认值即 PRD §3.5 的参数清单。 */
export const DEFAULT_GLOBAL_CONFIG: GlobalConfig = {
  modelId: 'gemini-3.5-flash',
  promptVersion: 'v1',
  maxOutputTokens: 4096,
  pricing: {
    inputPerM: 1.5,
    outputPerM: 9.0,
    cachedInputPerM: 0.15,
    searchPerK: 35,
  },
  globalDailyBudgetUsd: 50,
  budgetTimezone: 'Asia/Singapore',
  tenantDefaults: {
    dailyUsd: 10,
    rpm: 10,
    maxMsgChars: 8000,
    uploadsPerDay: 20,
    maxFileMb: 10,
  },
  reportHourLocal: 8,
}

/** 生效值合并：租户覆盖 ?? 全局默认（纯函数，重点单测对象）。 */
export function effectiveLimits(
  config: GlobalConfig,
  overrides: TenantLimitOverrides | undefined,
): TenantLimits {
  const d = config.tenantDefaults
  return {
    dailyUsd: overrides?.dailyUsd ?? d.dailyUsd,
    rpm: overrides?.rpm ?? d.rpm,
    maxMsgChars: overrides?.maxMsgChars ?? d.maxMsgChars,
    uploadsPerDay: overrides?.uploadsPerDay ?? d.uploadsPerDay,
    maxFileMb: overrides?.maxFileMb ?? d.maxFileMb,
  }
}

/** 危险参数：Admin UI 需二次确认，审计标记 dangerous。 */
export const DANGEROUS_KEYS: ReadonlyArray<keyof GlobalConfig> = [
  'modelId',
  'pricing',
  'globalDailyBudgetUsd',
]

/** 真常量（不可在运行时调整的）。可调参数一律走配置中心 lib/config。 */

export const SLUG_LENGTH = 22 // 128-bit 熵的 base62 下限
export const CONV_ID_LENGTH = 20
export const FILE_ID_LENGTH = 16

/** 送入模型的对话历史字符预算（超出从最旧轮次截断） */
export const MAX_CONTEXT_CHARS = 24_000

/** 上传文件送入模型时文本类的截断上限（字符） */
export const MAX_FILE_TEXT_CHARS = 60_000

/** 预扣估算：字符→token 的粗略除数（CJK 偏保守） */
export const CHARS_PER_TOKEN_ESTIMATE = 3

export const USD_ROUNDING_DECIMALS = 6

export const UPLOAD_EXTENSION_ALLOWLIST = [
  'txt',
  'log',
  'md',
  'json',
  'yaml',
  'yml',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'pdf',
] as const

export const ERROR_CODES = {
  VALIDATION: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  TENANT_SUSPENDED: 'TENANT_SUSPENDED',
  BUDGET_EXHAUSTED_GLOBAL: 'BUDGET_EXHAUSTED_GLOBAL',
  BUDGET_EXHAUSTED_TENANT: 'BUDGET_EXHAUSTED_TENANT',
  RATE_LIMITED: 'RATE_LIMITED',
  UPLOAD_REJECTED: 'UPLOAD_REJECTED',
  FORBIDDEN: 'FORBIDDEN',
  INTERNAL: 'INTERNAL_ERROR',
} as const

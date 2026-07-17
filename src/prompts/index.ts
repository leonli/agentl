import { L_SYSTEM_PROMPT_V1 } from './l-system-v1'

/** 提示词版本注册表：新版本加文件 + 加一行；Admin 设置中心 promptVersion 只能选这里有的。 */
export const PROMPT_REGISTRY: Readonly<Record<string, string>> = {
  v1: L_SYSTEM_PROMPT_V1,
}

export const KNOWN_PROMPT_VERSIONS = Object.keys(PROMPT_REGISTRY)

const FALLBACK_VERSION = 'v1'

/** 未知版本回退 v1（配置写入时已在 admin API 校验过，这里是最后防线）。 */
export function getSystemPrompt(version: string): string {
  const prompt = PROMPT_REGISTRY[version]
  if (prompt) return prompt
  console.warn(JSON.stringify({ severity: 'WARNING', message: 'unknown promptVersion, fallback', version }))
  return PROMPT_REGISTRY[FALLBACK_VERSION] as string
}

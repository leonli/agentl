import { NextResponse } from 'next/server'
import { withAdmin } from '@/lib/api/admin'
import { DANGEROUS_KEYS, DEFAULT_GLOBAL_CONFIG } from '@/lib/config/schema'
import { ValidationError } from '@/lib/errors'
import { KNOWN_PROMPT_VERSIONS } from '@/prompts'

export const runtime = 'nodejs'

export const GET = withAdmin((_req, _ctx: unknown, services) => {
  return Promise.resolve(
    NextResponse.json({
      config: services.config.get(),
      defaults: DEFAULT_GLOBAL_CONFIG,
      promptVersions: KNOWN_PROMPT_VERSIONS,
      dangerousKeys: DANGEROUS_KEYS,
    }),
  )
})

/** 参数设置中心写路径（PRD §3.5）：校验 → 持久化 → 审计（旧值→新值）。 */
export const PUT = withAdmin(async (req, _ctx: unknown, services, actor) => {
  const patch = (await req.json()) as Record<string, unknown>
  if (
    typeof patch.promptVersion === 'string' &&
    !KNOWN_PROMPT_VERSIONS.includes(patch.promptVersion)
  ) {
    throw new ValidationError(`unknown promptVersion ${patch.promptVersion}`)
  }
  const before = services.config.get()
  const after = await services.config.update(patch)
  const touchedKeys = Object.keys(patch)
  await services.store.audit.append({
    ts: new Date().toISOString(),
    actor,
    action: 'config.update',
    before: pick(before, touchedKeys),
    after: pick(after, touchedKeys),
    dangerous: touchedKeys.some((key) => (DANGEROUS_KEYS as readonly string[]).includes(key)),
  })
  return NextResponse.json({ config: after })
})

function pick(obj: object, keys: string[]): Record<string, unknown> {
  const source = obj as Record<string, unknown>
  return Object.fromEntries(keys.filter((k) => k in source).map((k) => [k, source[k]]))
}

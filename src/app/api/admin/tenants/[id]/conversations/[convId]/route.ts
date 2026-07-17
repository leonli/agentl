import { NextResponse } from 'next/server'
import { withAdmin } from '@/lib/api/admin'
import { NotFoundError } from '@/lib/errors'
import { requireTenantById } from '@/lib/tenancy/resolve'
import { getUploadStorage } from '@/lib/uploads/storage'

export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string; convId: string }> }

/** 对话浏览器第二层：消息原文（仅 admin 经 IAP 可达）。 */
export const GET = withAdmin<Ctx>(async (_req, ctx, services) => {
  const { id, convId } = await ctx.params
  const tenant = await requireTenantById(services.store.tenants, id)
  const conversation = await services.store.conversations.get(tenant.id, convId)
  if (!conversation) throw new NotFoundError(`conversation ${convId}`)
  const messages = await services.store.messages.list(tenant.id, convId)
  return NextResponse.json({ conversation, messages })
})

/** 删除会话（PRD A4 扩展）：连带全部消息与 GCS 附件，审计留痕。 */
export const DELETE = withAdmin<Ctx>(async (_req, ctx, services, actor) => {
  const { id, convId } = await ctx.params
  const tenant = await requireTenantById(services.store.tenants, id)
  const conversation = await services.store.conversations.get(tenant.id, convId)
  if (!conversation) throw new NotFoundError(`conversation ${convId}`)

  await services.store.conversations.delete(tenant.id, convId)
  const storage = getUploadStorage(services.env.AGENTL_UPLOAD_BUCKET)
  await storage.deletePrefix(`tenants/${tenant.id}/${convId}/`)

  await services.store.audit.append({
    ts: new Date().toISOString(),
    actor,
    action: 'conversation.delete',
    target: `${tenant.id}/${convId}`,
    before: { userName: conversation.userName, turnCount: conversation.turnCount },
    dangerous: true,
  })
  return NextResponse.json({ ok: true })
})

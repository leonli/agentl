import { NextResponse } from 'next/server'
import { withAdmin } from '@/lib/api/admin'
import { requireTenantById } from '@/lib/tenancy/resolve'

export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string }> }

/** 对话浏览器第一层：租户 → 对话列表（含用户名，PRD A4）。 */
export const GET = withAdmin<Ctx>(async (_req, ctx, services) => {
  const { id } = await ctx.params
  const tenant = await requireTenantById(services.store.tenants, id)
  const conversations = await services.store.conversations.list(tenant.id, 200)
  return NextResponse.json({ conversations })
})

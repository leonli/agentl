import { NextResponse } from 'next/server'
import { withAdmin } from '@/lib/api/admin'
import { newSlug } from '@/lib/ids'
import { requireTenantById } from '@/lib/tenancy/resolve'
import { slugPrefix } from '@/lib/logger'

export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string }> }

/** 轮换 slug：旧 URL 立即失效，历史数据保留（PRD A1）。 */
export const POST = withAdmin<Ctx>(async (_req, ctx, services, actor) => {
  const { id } = await ctx.params
  const before = await requireTenantById(services.store.tenants, id)
  const tenant = await services.store.tenants.rotateSlug(before.id, newSlug())
  await services.store.audit.append({
    ts: new Date().toISOString(),
    actor,
    action: 'tenant.rotateSlug',
    target: tenant.id,
    before: { slug: slugPrefix(before.slug) },
    after: { slug: slugPrefix(tenant.slug) },
    dangerous: true,
  })
  return NextResponse.json({ tenant })
})

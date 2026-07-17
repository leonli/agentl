import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAdmin } from '@/lib/api/admin'
import { TenantLimitOverridesSchema } from '@/lib/config/schema'
import { requireTenantById } from '@/lib/tenancy/resolve'

export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string }> }

const PatchSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    notes: z.string().max(2000).optional(),
    status: z.enum(['active', 'suspended', 'revoked']).optional(),
    limits: TenantLimitOverridesSchema.optional(),
  })
  .strict()

export const GET = withAdmin<Ctx>(async (_req, ctx, services) => {
  const { id } = await ctx.params
  const tenant = await requireTenantById(services.store.tenants, id)
  return NextResponse.json({ tenant })
})

export const PATCH = withAdmin<Ctx>(async (req, ctx, services, actor) => {
  const { id } = await ctx.params
  const before = await requireTenantById(services.store.tenants, id)
  const patch = PatchSchema.parse(await req.json())
  const tenant = await services.store.tenants.update(before.id, patch)
  await services.store.audit.append({
    ts: new Date().toISOString(),
    actor,
    action: 'tenant.update',
    target: tenant.id,
    before: { status: before.status, limits: before.limits, name: before.name },
    after: { status: tenant.status, limits: tenant.limits, name: tenant.name },
    // 回收/暂停影响客户可用性,标记 dangerous 供审计过滤
    dangerous: patch.status === 'revoked' || patch.status === 'suspended',
  })
  return NextResponse.json({ tenant })
})

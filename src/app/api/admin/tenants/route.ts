import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAdmin } from '@/lib/api/admin'
import { newSlug } from '@/lib/ids'

export const runtime = 'nodejs'

const CreateSchema = z.object({
  name: z.string().min(1).max(120),
  notes: z.string().max(2000).optional(),
})

export const GET = withAdmin(async (_req, _ctx: unknown, services) => {
  const tenants = await services.store.tenants.list()
  return NextResponse.json({ tenants })
})

export const POST = withAdmin(async (req, _ctx: unknown, services, actor) => {
  const body = CreateSchema.parse(await req.json())
  const tenant = await services.store.tenants.create({
    name: body.name,
    slug: newSlug(),
    ...(body.notes !== undefined ? { notes: body.notes } : {}),
  })
  await services.store.audit.append({
    ts: new Date().toISOString(),
    actor,
    action: 'tenant.create',
    target: tenant.id,
    after: { name: tenant.name },
  })
  return NextResponse.json({ tenant }, { status: 201 })
})

import { NextResponse } from 'next/server'
import { withAdmin } from '@/lib/api/admin'

export const runtime = 'nodejs'

export const GET = withAdmin(async (_req, _ctx: unknown, services) => {
  const entries = await services.store.audit.list(200)
  return NextResponse.json({ entries })
})

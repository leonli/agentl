import { NextResponse } from 'next/server'
import { withAdmin } from '@/lib/api/admin'

export const runtime = 'nodejs'

export const GET = withAdmin(async (req, _ctx: unknown, services) => {
  const url = new URL(req.url)
  const date = url.searchParams.get('date')
  if (date) {
    const report = await services.store.reports.get(date)
    return NextResponse.json({ report })
  }
  const reports = await services.store.reports.list(30)
  return NextResponse.json({ reports })
})

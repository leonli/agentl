import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAdmin } from '@/lib/api/admin'
import { generateDailyReport } from '@/lib/report/generate'

export const runtime = 'nodejs'
export const maxDuration = 300

const BodySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })

/** Admin 手动补生成某天的报告（默认昨天）。 */
export const POST = withAdmin(async (req, _ctx: unknown, services, actor) => {
  const body = BodySchema.parse(await req.json().catch(() => ({})))
  const result = await generateDailyReport(services, body.date)
  await services.store.audit.append({
    ts: new Date().toISOString(),
    actor,
    action: 'report.generate',
    target: result.date,
  })
  return NextResponse.json({ date: result.date })
})

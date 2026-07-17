import Link from 'next/link'
import { getServices } from '@/lib/services'
import { Markdown } from '@/components/chat/markdown'
import { ReportGenerateButton } from '@/components/admin/report-generate-button'

export const dynamic = 'force-dynamic'

/** 每日报告页（PRD A5/§3.4）。 */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>
}) {
  const { date } = await searchParams
  const services = await getServices()
  const reports = await services.store.reports.list(30)
  const selected = date ? await services.store.reports.get(date) : (reports[0] ?? null)

  return (
    <div className="flex gap-8">
      <aside className="w-44 shrink-0">
        <h2 className="text-base font-bold">每日报告</h2>
        <ReportGenerateButton />
        <ul className="mt-3 space-y-1">
          {reports.map((report) => (
            <li key={report.date}>
              <Link
                href={`/admin/reports?date=${report.date}`}
                className={`block rounded-lg px-3 py-1.5 text-sm hover:bg-[#e8f0fe] ${
                  selected?.date === report.date ? 'bg-[#e8f0fe] font-medium text-[#174ea6]' : ''
                }`}
              >
                {report.date}
              </Link>
            </li>
          ))}
          {reports.length === 0 && <li className="text-sm text-[#9aa0a6]">暂无报告</li>}
        </ul>
      </aside>
      <div className="min-w-0 max-w-3xl flex-1">
        {selected ? (
          <article className="rounded-xl border border-[#dadce0] p-6">
            <Markdown content={selected.markdown} />
          </article>
        ) : (
          <p className="mt-10 text-sm text-[#9aa0a6]">
            报告在每日 {services.config.get().reportHourLocal}:00（{services.config.get().budgetTimezone}
            ）自动生成，明天早上来看第一份。
          </p>
        )}
      </div>
    </div>
  )
}

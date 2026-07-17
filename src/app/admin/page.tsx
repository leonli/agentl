import Link from 'next/link'
import { StatTile } from '@/components/admin/stat-tile'
import { StatusBadge } from '@/components/admin/status-badge'
import { CostBarChart, type DayPoint } from '@/components/admin/cost-bar-chart'
import { BudgetMeter } from '@/components/admin/budget-meter'
import { effectiveLimits } from '@/lib/config/schema'
import { dayKey } from '@/lib/metering/pricing'
import { getServices } from '@/lib/services'

export const dynamic = 'force-dynamic'

/** 看板（PRD A3）：今日 KPI + 近 14 天成本 + 每租户用量与预算利用率。 */
export default async function AdminDashboard() {
  const services = await getServices()
  const config = services.config.get()
  const now = new Date()
  const today = dayKey(now, config.budgetTimezone)

  const [globalToday, tenantDays, tenants] = await Promise.all([
    services.store.usage.getGlobalDay(today),
    services.store.usage.listTenantDays(today),
    services.store.tenants.list(),
  ])
  const history: DayPoint[] = (
    await Promise.all(
      Array.from({ length: 14 }, (_, i) => {
        const day = dayKey(new Date(now.getTime() - i * 86_400_000), config.budgetTimezone)
        return services.store.usage
          .getGlobalDay(day)
          .then((u) => ({ day, costUsd: u.costUsd, requests: u.requests }))
      }),
    )
  ).reverse()

  const activeTenants = tenants.filter((t) => t.status === 'active')
  const globalSpent = globalToday.costUsd + globalToday.reservedUsd

  return (
    <div>
      <h2 className="text-xl font-bold">看板 · {today}</h2>
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile
          label={`今日成本 / 全局预算 $${config.globalDailyBudgetUsd}`}
          value={`$${globalSpent.toFixed(2)}`}
          hint={`输入 ${globalToday.inputTokens.toLocaleString()} tok · 输出 ${globalToday.outputTokens.toLocaleString()} tok`}
          alert={globalSpent >= config.globalDailyBudgetUsd}
        />
        <StatTile label="今日请求" value={String(globalToday.requests)} />
        <StatTile
          label="今日限流/拒绝"
          value={String(globalToday.throttled)}
          alert={globalToday.throttled > 20}
        />
        <StatTile label="活跃入口" value={`${activeTenants.length} / ${tenants.length}`} />
      </div>

      <div className="mt-6">
        <CostBarChart points={history} budgetUsd={config.globalDailyBudgetUsd} />
      </div>

      <h3 className="mt-8 text-base font-semibold">今日各入口用量</h3>
      <div className="mt-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-[#1a73e8] text-left text-white">
            <th className="px-3 py-2 font-medium">客户</th>
            <th className="px-3 py-2 font-medium">状态</th>
            <th className="px-3 py-2 font-medium">请求</th>
            <th className="px-3 py-2 font-medium">tokens (入/出)</th>
            <th className="px-3 py-2 font-medium">限流</th>
            <th className="px-3 py-2 font-medium">成本 / 日预算</th>
            <th className="px-3 py-2 font-medium">利用率</th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((tenant) => {
            const usage = tenantDays[tenant.id]
            const limits = effectiveLimits(config, tenant.limits)
            const spent = usage ? usage.costUsd + usage.reservedUsd : 0
            return (
              <tr key={tenant.id} className="border-b border-[#dadce0] hover:bg-[#f8f9fa]">
                <td className="px-3 py-2">
                  <Link className="text-[#1a73e8] hover:underline" href={`/admin/tenants/${tenant.id}`}>
                    {tenant.name}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={tenant.status} />
                </td>
                <td className="px-3 py-2">{usage?.requests ?? 0}</td>
                <td className="px-3 py-2 text-[#5f6368]">
                  {(usage?.inputTokens ?? 0).toLocaleString()} /{' '}
                  {(usage?.outputTokens ?? 0).toLocaleString()}
                </td>
                <td className="px-3 py-2">{usage?.throttled ?? 0}</td>
                <td className="px-3 py-2">
                  ${spent.toFixed(2)} / ${limits.dailyUsd}
                </td>
                <td className="px-3 py-2">
                  <BudgetMeter spentUsd={spent} budgetUsd={limits.dailyUsd} />
                </td>
              </tr>
            )
          })}
          {tenants.length === 0 && (
            <tr>
              <td colSpan={7} className="px-3 py-6 text-center text-[#9aa0a6]">
                还没有客户入口，去「客户入口」页创建第一个
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
    </div>
  )
}

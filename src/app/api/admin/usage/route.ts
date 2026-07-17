import { NextResponse } from 'next/server'
import { withAdmin } from '@/lib/api/admin'
import { dayKey } from '@/lib/metering/pricing'

export const runtime = 'nodejs'

/** 看板数据：今日全局+每租户聚合 + 近 N 天趋势（直接读聚合文档，不扫对话）。 */
export const GET = withAdmin(async (req, _ctx: unknown, services) => {
  const url = new URL(req.url)
  const days = Math.min(30, Math.max(1, Number(url.searchParams.get('days') ?? 14)))
  const config = services.config.get()
  const timezone = config.budgetTimezone
  const now = new Date()
  const today = dayKey(now, timezone)

  const [globalToday, tenantDays, tenants] = await Promise.all([
    services.store.usage.getGlobalDay(today),
    services.store.usage.listTenantDays(today),
    services.store.tenants.list(),
  ])

  const history = await Promise.all(
    Array.from({ length: days }, (_, i) => {
      const day = dayKey(new Date(now.getTime() - i * 86_400_000), timezone)
      return services.store.usage.getGlobalDay(day).then((usage) => ({ day, ...usage }))
    }),
  )

  return NextResponse.json({
    today,
    budget: {
      globalDailyBudgetUsd: config.globalDailyBudgetUsd,
      tenantDefaultDailyUsd: config.tenantDefaults.dailyUsd,
    },
    global: globalToday,
    tenants: tenants.map((tenant) => ({
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      limits: tenant.limits,
      usage: tenantDays[tenant.id] ?? null,
    })),
    history: history.reverse(),
  })
})

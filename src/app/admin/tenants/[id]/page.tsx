import Link from 'next/link'
import { effectiveLimits } from '@/lib/config/schema'
import { dayKey } from '@/lib/metering/pricing'
import { getServices } from '@/lib/services'
import { requireTenantById } from '@/lib/tenancy/resolve'
import { ConversationDeleteButton } from '@/components/admin/conversation-delete-button'
import { StatusBadge } from '@/components/admin/status-badge'
import { TenantControls } from '@/components/admin/tenant-controls'
import type { Conversation } from '@/lib/store/types'

export const dynamic = 'force-dynamic'

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const services = await getServices()
  const tenant = await requireTenantById(services.store.tenants, id)
  const config = services.config.get()
  const limits = effectiveLimits(config, tenant.limits)
  const today = dayKey(new Date(), config.budgetTimezone)
  const [usage, conversations] = await Promise.all([
    services.store.usage.getTenantDay(tenant.id, today),
    services.store.conversations.list(tenant.id, 100),
  ])

  return (
    <div>
      <p className="text-xs text-[#5f6368]">
        <Link href="/admin/tenants" className="text-[#1a73e8] hover:underline">
          客户入口
        </Link>{' '}
        / {tenant.name}
      </p>
      <h2 className="mt-1 flex items-center gap-3 text-xl font-bold">
        {tenant.name}
        <StatusBadge status={tenant.status} />
      </h2>

      <TenantControls
        tenant={{ id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status, limits: tenant.limits }}
        defaults={config.tenantDefaults}
        effective={limits}
      />

      <h3 className="mt-8 text-base font-semibold">
        对话（{conversations.length}）
        <span className="ml-3 text-xs font-normal text-[#5f6368]">
          今日：{usage.requests} 请求 · ${usage.costUsd.toFixed(2)} · 限流 {usage.throttled} 次
        </span>
      </h3>

      {conversations.length === 0 && <p className="mt-4 text-sm text-[#9aa0a6]">暂无对话</p>}

      {groupByUser(conversations).map(([user, convs]) => (
        <section key={user} data-testid="user-group" className="mt-5">
          <h4 className="flex flex-wrap items-baseline gap-x-3 text-sm font-semibold">
            {user}
            <span className="text-xs font-normal text-[#5f6368]">
              {convs.length} 个会话 · ${convs.reduce((sum, c) => sum + c.costUsd, 0).toFixed(3)}
            </span>
          </h4>
          <div className="mt-2 overflow-x-auto rounded-xl border border-[#dadce0]">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-[#f1f3f4] text-left">
                  <th className="px-3 py-2 font-medium">主题</th>
                  <th className="px-3 py-2 font-medium">开始时间</th>
                  <th className="px-3 py-2 font-medium">轮次</th>
                  <th className="px-3 py-2 font-medium">成本</th>
                  <th className="px-3 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {convs.map((conv) => (
                  <tr key={conv.id} className="border-t border-[#dadce0] hover:bg-[#f8f9fa]">
                    <td className="max-w-56 truncate px-3 py-2">{conv.title ?? '新对话'}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-[#5f6368]">
                      {conv.startedAt.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="px-3 py-2">{conv.turnCount}</td>
                    <td className="px-3 py-2">${conv.costUsd.toFixed(3)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Link
                        className="mr-3 text-[#1a73e8] hover:underline"
                        href={`/admin/tenants/${tenant.id}/conversations/${conv.id}`}
                      >
                        查看对话
                      </Link>
                      <ConversationDeleteButton
                        tenantId={tenant.id}
                        conversationId={conv.id}
                        userName={conv.userName}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}

/** 会话按用户昵称分组（与 C 端"只见自己"同一视角），组内按最近活跃排序。 */
function groupByUser(conversations: Conversation[]): Array<[string, Conversation[]]> {
  const groups = new Map<string, Conversation[]>()
  for (const conv of conversations) {
    const list = groups.get(conv.userName) ?? []
    list.push(conv)
    groups.set(conv.userName, list)
  }
  return [...groups.entries()].sort(
    (a, b) => (b[1][0]?.lastActiveAt ?? '').localeCompare(a[1][0]?.lastActiveAt ?? ''),
  )
}

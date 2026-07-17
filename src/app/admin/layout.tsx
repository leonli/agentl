import { headers } from 'next/headers'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { requireAdmin } from '@/lib/admin/auth'
import { getServices } from '@/lib/services'

export const dynamic = 'force-dynamic'

const NAV = [
  { href: '/admin', label: '看板' },
  { href: '/admin/tenants', label: '客户入口' },
  { href: '/admin/reports', label: '每日报告' },
  { href: '/admin/settings', label: '参数设置' },
  { href: '/admin/audit', label: '审计日志' },
]

/** Admin 区域：LB 层 IAP 之外的应用层第二道校验（页面与 API 同一防线）。 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const services = await getServices()
  const actor = await requireAdmin(await headers(), services.env)
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* 手机：顶栏 + 横滑导航；md 及以上：左侧栏 */}
      <aside className="shrink-0 border-b border-[#dadce0] bg-[#f8f9fa] md:w-52 md:border-r md:border-b-0 md:px-4 md:py-6">
        <div className="flex items-center justify-between px-4 pt-3 md:block md:px-2 md:pt-0">
          <h1 className="text-lg font-bold text-[#174ea6]">
            Agent<span className="text-[#1a73e8]">L</span>
            <span className="ml-1 text-xs font-normal text-[#5f6368]">admin</span>
          </h1>
          <p className="max-w-[50vw] truncate text-[11px] text-[#9aa0a6] md:hidden">{actor}</p>
        </div>
        <nav
          data-testid="admin-nav"
          className="flex gap-1 overflow-x-auto px-2 py-2 md:mt-6 md:flex-col md:overflow-visible md:px-0"
        >
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-lg px-3 py-2 text-sm whitespace-nowrap text-[#202124] hover:bg-[#e8f0fe] hover:text-[#174ea6]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <p className="mt-8 hidden px-2 text-[11px] break-all text-[#9aa0a6] md:block">{actor}</p>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-5 md:px-8 md:py-6">{children}</main>
    </div>
  )
}

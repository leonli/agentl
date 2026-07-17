import type { TenantStatus } from '@/lib/store/types'

/** 状态药丸标签：底色 + 文字 + 符号三重区分（不只靠颜色），管理员一眼分辨。 */
const BADGES: Record<TenantStatus, { text: string; cls: string }> = {
  active: { text: '● 活跃', cls: 'bg-[#e6f4ea] text-[#188038] border-[#ceead6]' },
  suspended: { text: '⏸ 已暂停', cls: 'bg-[#fef7e0] text-[#b26a00] border-[#fdd663]' },
  revoked: { text: '✕ 已回收', cls: 'bg-[#fce8e6] text-[#c5221f] border-[#fad2cf]' },
}

export function StatusBadge({ status }: { status: TenantStatus }) {
  const badge = BADGES[status]
  return (
    <span
      data-testid="status-badge"
      data-status={status}
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${badge.cls}`}
    >
      {badge.text}
    </span>
  )
}

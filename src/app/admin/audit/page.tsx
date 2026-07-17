import { getServices } from '@/lib/services'

export const dynamic = 'force-dynamic'

export default async function AuditPage() {
  const services = await getServices()
  const entries = await services.store.audit.list(200)
  return (
    <div>
      <h2 className="text-xl font-bold">审计日志</h2>
      <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-[#f1f3f4] text-left">
            <th className="px-3 py-2 font-medium">时间</th>
            <th className="px-3 py-2 font-medium">操作人</th>
            <th className="px-3 py-2 font-medium">动作</th>
            <th className="px-3 py-2 font-medium">变更</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, i) => (
            <tr key={i} className="border-b border-[#dadce0] align-top">
              <td className="px-3 py-2 whitespace-nowrap text-[#5f6368]">
                {entry.ts.slice(0, 19).replace('T', ' ')}
              </td>
              <td className="px-3 py-2">{entry.actor}</td>
              <td className="px-3 py-2">
                {entry.action}
                {entry.dangerous && <span className="ml-1 text-xs text-[#c5221f]">危险</span>}
              </td>
              <td className="px-3 py-2 text-xs text-[#5f6368]">
                {entry.before != null && <div>旧: {JSON.stringify(entry.before)}</div>}
                {entry.after != null && <div>新: {JSON.stringify(entry.after)}</div>}
              </td>
            </tr>
          ))}
          {entries.length === 0 && (
            <tr>
              <td colSpan={4} className="px-3 py-6 text-center text-[#9aa0a6]">
                暂无记录
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
    </div>
  )
}

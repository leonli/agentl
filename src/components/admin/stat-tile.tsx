/** KPI 瓦片：无图形的 hero number（dataviz: stat tile 不需要 hover 层）。 */
export function StatTile({
  label,
  value,
  hint,
  alert = false,
}: {
  label: string
  value: string
  hint?: string
  alert?: boolean
}) {
  return (
    <div className="rounded-xl border border-[#dadce0] bg-white px-5 py-4">
      <p className="text-xs font-medium text-[#5f6368]">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${alert ? 'text-[#c5221f]' : 'text-[#202124]'}`}>
        {value}
        {alert && <span className="ml-2 align-middle text-xs font-medium">⚠ 超限</span>}
      </p>
      {hint && <p className="mt-0.5 text-[11px] text-[#9aa0a6]">{hint}</p>}
    </div>
  )
}

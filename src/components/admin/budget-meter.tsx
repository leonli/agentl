/**
 * 预算利用率仪表：百分比文字永远可见（状态不靠纯色传达）。
 * <70% 品牌蓝 / 70–90% warning / ≥90% serious，配文字标签。
 */
export function BudgetMeter({ spentUsd, budgetUsd }: { spentUsd: number; budgetUsd: number }) {
  const ratio = budgetUsd > 0 ? Math.min(1, spentUsd / budgetUsd) : 0
  const pct = Math.round(ratio * 100)
  const tone =
    ratio >= 0.9
      ? { fill: '#c5221f', label: '告急' }
      : ratio >= 0.7
        ? { fill: '#b26a00', label: '偏高' }
        : { fill: '#1a73e8', label: '' }
  return (
    <div className="flex min-w-36 items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#f1f3f4]">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(pct, spentUsd > 0 ? 3 : 0)}%`, background: tone.fill }}
        />
      </div>
      <span className="text-xs whitespace-nowrap text-[#5f6368]">
        {pct}%{tone.label && ` ${tone.label}`}
      </span>
    </div>
  )
}

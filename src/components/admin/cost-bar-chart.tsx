'use client'

import { useState } from 'react'

export interface DayPoint {
  day: string
  costUsd: number
  requests: number
}

/**
 * 近 N 天成本柱状图。单序列（标题即图例）、单轴、细柱 + 4px 圆角数据端、
 * 2px 柱间隙、recessive 网格、per-bar hover tooltip、末柱直接标值。
 */
export function CostBarChart({ points, budgetUsd }: { points: DayPoint[]; budgetUsd: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const width = 640
  const height = 180
  const pad = { top: 18, right: 8, bottom: 22, left: 40 }
  const plotW = width - pad.left - pad.right
  const plotH = height - pad.top - pad.bottom
  const max = Math.max(budgetUsd * 0.2, ...points.map((p) => p.costUsd)) * 1.1
  const barW = Math.max(4, plotW / points.length - 2) // 2px surface gap
  const x = (i: number) => pad.left + (plotW / points.length) * i + 1
  const y = (v: number) => pad.top + plotH - (v / max) * plotH
  const gridLines = [0.25, 0.5, 0.75, 1].map((f) => max * f)
  const hovered = hover !== null ? points[hover] : undefined

  return (
    <div className="relative rounded-xl border border-[#dadce0] bg-white p-5">
      <h3 className="text-sm font-semibold text-[#202124]">近 {points.length} 天成本（USD）</h3>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 w-full"
        role="img"
        aria-label={`近${points.length}天每日成本柱状图`}
      >
        {gridLines.map((v) => (
          <g key={v}>
            <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke="#f1f3f4" />
            <text x={pad.left - 6} y={y(v) + 3} textAnchor="end" fontSize="9" fill="#9aa0a6">
              {v >= 1 ? v.toFixed(0) : v.toFixed(2)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const barH = Math.max(p.costUsd > 0 ? 2 : 0, (p.costUsd / max) * plotH)
          return (
            <g key={p.day}>
              {/* 命中区大于柱本身（hit target > mark） */}
              <rect
                x={x(i) - 1}
                y={pad.top}
                width={barW + 2}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
              <rect
                x={x(i)}
                y={y(p.costUsd) - (p.costUsd > 0 ? 0 : -plotH)}
                width={barW}
                height={barH}
                rx={4}
                ry={4}
                fill={hover === i ? '#174ea6' : '#1a73e8'}
                style={{ pointerEvents: 'none' }}
              />
              {/* 底部基线补齐圆角（rounded data-end 只在顶端） */}
              {barH > 4 && (
                <rect
                  x={x(i)}
                  y={pad.top + plotH - 4}
                  width={barW}
                  height={4}
                  fill={hover === i ? '#174ea6' : '#1a73e8'}
                  style={{ pointerEvents: 'none' }}
                />
              )}
              {(i === points.length - 1 || i % 3 === 0) && (
                <text
                  x={x(i) + barW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="9"
                  fill="#5f6368"
                >
                  {p.day.slice(5)}
                </text>
              )}
              {i === points.length - 1 && p.costUsd > 0 && (
                <text
                  x={x(i) + barW / 2}
                  y={y(p.costUsd) - 4}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="600"
                  fill="#202124"
                >
                  ${p.costUsd.toFixed(2)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {hovered && (
        <div className="pointer-events-none absolute top-10 right-6 rounded-lg border border-[#dadce0] bg-white px-3 py-2 text-xs shadow-sm">
          <p className="font-semibold text-[#202124]">{hovered.day}</p>
          <p className="text-[#5f6368]">成本 ${hovered.costUsd.toFixed(4)}</p>
          <p className="text-[#5f6368]">请求 {hovered.requests}</p>
        </div>
      )}
    </div>
  )
}

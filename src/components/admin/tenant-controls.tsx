'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { TenantLimits, TenantLimitOverrides } from '@/lib/config/schema'

interface TenantView {
  id: string
  name: string
  slug: string
  status: string
  limits: TenantLimitOverrides
}

const LIMIT_FIELDS: Array<{ key: keyof TenantLimits; label: string; step?: string }> = [
  { key: 'dailyUsd', label: '日预算 (USD)', step: '0.5' },
  { key: 'rpm', label: 'RPM' },
  { key: 'maxMsgChars', label: '消息长度上限' },
  { key: 'uploadsPerDay', label: '每日上传数' },
  { key: 'maxFileMb', label: '单文件 MB', step: '1' },
]

/** 租户操作台：入口链接 / 暂停恢复 / 回收 / 轮换 / 限流覆盖值（PRD A1+A2）。 */
export function TenantControls({
  tenant,
  defaults,
  effective,
}: {
  tenant: TenantView
  defaults: TenantLimits
  effective: TenantLimits
}) {
  const router = useRouter()
  const [overrides, setOverrides] = useState<Record<string, string>>(
    Object.fromEntries(
      LIMIT_FIELDS.map(({ key }) => [key, tenant.limits[key] != null ? String(tenant.limits[key]) : '']),
    ),
  )
  const [message, setMessage] = useState<string | null>(null)
  const entryUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/c/${tenant.slug}`

  async function call(path: string, init: RequestInit, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return
    setMessage(null)
    const res = await fetch(path, init)
    if (!res.ok) {
      setMessage(((await res.json()) as { message?: string }).message ?? '操作失败')
      return
    }
    setMessage('已保存')
    router.refresh()
  }

  const patch = (body: unknown, confirmText?: string) =>
    call(
      `/api/admin/tenants/${tenant.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      confirmText,
    )

  async function saveLimits() {
    const limits: Record<string, number> = {}
    for (const [key, value] of Object.entries(overrides)) {
      if (value.trim() !== '') limits[key] = Number(value)
    }
    await patch({ limits })
  }

  return (
    <div className="mt-4 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-5">
      <div className="flex flex-wrap items-center gap-3">
        <code
          data-testid="entry-url"
          className="rounded-lg border border-[#dadce0] bg-white px-3 py-1.5 text-xs break-all"
        >
          {entryUrl}
        </code>
        <button
          className="rounded-lg border border-[#dadce0] bg-white px-3 py-1.5 text-xs hover:bg-[#e8f0fe]"
          onClick={() => void navigator.clipboard.writeText(entryUrl)}
        >
          复制链接
        </button>
        {tenant.status === 'active' ? (
          <button
            data-testid="suspend-btn"
            className="rounded-lg border border-[#f29900] px-3 py-1.5 text-xs text-[#b26a00] hover:bg-amber-50"
            onClick={() => void patch({ status: 'suspended' }, `暂停 ${tenant.name} 的入口？客户将立即无法使用。`)}
          >
            暂停入口
          </button>
        ) : tenant.status === 'suspended' ? (
          <button
            className="rounded-lg border border-[#188038] px-3 py-1.5 text-xs text-[#188038] hover:bg-green-50"
            onClick={() => void patch({ status: 'active' })}
          >
            恢复入口
          </button>
        ) : null}
        {tenant.status !== 'revoked' && (
          <>
            <button
              data-testid="revoke-btn"
              className="rounded-lg border border-[#c5221f] px-3 py-1.5 text-xs text-[#c5221f] hover:bg-red-50"
              onClick={() =>
                void patch({ status: 'revoked' }, `回收 ${tenant.name} 的入口？旧 URL 将永久失效（数据保留）。`)
              }
            >
              回收入口
            </button>
            <button
              className="rounded-lg border border-[#dadce0] bg-white px-3 py-1.5 text-xs hover:bg-[#e8f0fe]"
              onClick={() =>
                void call(
                  `/api/admin/tenants/${tenant.id}/rotate`,
                  { method: 'POST' },
                  '轮换 slug？旧链接立即失效，需要把新链接重新发给客户。',
                )
              }
            >
              轮换链接
            </button>
          </>
        )}
        {message && <span className="text-xs text-[#188038]">{message}</span>}
      </div>

      <div className="mt-4">
        <p className="text-xs font-medium text-[#5f6368]">
          限流覆盖值（留空 = 继承全局默认；当前生效值见占位符）
        </p>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          {LIMIT_FIELDS.map(({ key, label, step }) => (
            <label key={key} className="text-xs text-[#5f6368]">
              {label}
              <br />
              <input
                data-testid={`limit-${key}`}
                type="number"
                step={step ?? '1'}
                min="0"
                className="mt-1 w-28 rounded-lg border border-[#dadce0] bg-white px-2 py-1.5 text-sm text-[#202124] outline-none focus:border-[#1a73e8]"
                placeholder={`${effective[key]}${tenant.limits[key] == null ? `（默认 ${defaults[key]}）` : ''}`}
                value={overrides[key] ?? ''}
                onChange={(e) => setOverrides((prev) => ({ ...prev, [key]: e.target.value }))}
              />
            </label>
          ))}
          <button
            data-testid="save-limits-btn"
            className="rounded-lg bg-[#1a73e8] px-4 py-2 text-sm font-medium text-white hover:bg-[#174ea6]"
            onClick={() => void saveLimits()}
          >
            保存限流
          </button>
        </div>
      </div>
    </div>
  )
}

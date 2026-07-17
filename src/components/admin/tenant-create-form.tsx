'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

export function TenantCreateForm() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!res.ok) {
        setError(((await res.json()) as { message?: string }).message ?? '创建失败')
        return
      }
      const { tenant } = (await res.json()) as { tenant: { id: string } }
      router.push(`/admin/tenants/${tenant.id}`)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="mt-4 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) void create()
      }}
    >
      <input
        data-testid="tenant-name-input"
        className="w-72 rounded-lg border border-[#dadce0] px-3 py-2 text-sm outline-none focus:border-[#1a73e8]"
        placeholder="客户名称（如 Acme Corp）"
        value={name}
        maxLength={120}
        onChange={(e) => setName(e.target.value)}
      />
      <button
        data-testid="tenant-create-btn"
        disabled={busy || !name.trim()}
        className="rounded-lg bg-[#1a73e8] px-4 py-2 text-sm font-medium text-white hover:bg-[#174ea6] disabled:opacity-40"
      >
        创建入口
      </button>
      {error && <span className="text-sm text-red-700">{error}</span>}
    </form>
  )
}

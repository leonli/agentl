'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

export function ReportGenerateButton() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function generate() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/reports/generate', { method: 'POST' })
      if (!res.ok) {
        setError(((await res.json()) as { message?: string }).message ?? '生成失败')
        return
      }
      const { date } = (await res.json()) as { date: string }
      router.push(`/admin/reports?date=${date}`)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3">
      <button
        data-testid="report-generate-btn"
        disabled={busy}
        onClick={() => void generate()}
        className="rounded-lg border border-[#dadce0] px-3 py-1.5 text-xs text-[#174ea6] hover:bg-[#e8f0fe] disabled:opacity-40"
      >
        {busy ? '生成中…' : '手动生成昨日报告'}
      </button>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  )
}

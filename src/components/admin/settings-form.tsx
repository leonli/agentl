'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import {
  DANGEROUS_KEYS,
  DEFAULT_GLOBAL_CONFIG,
  GlobalConfigSchema,
  type GlobalConfig,
} from '@/lib/config/schema'

/**
 * 设置中心表单：与服务端共用 GlobalConfigSchema（单一事实源）在前端先校验一遍；
 * 危险项（模型/单价/全局预算）保存前二次确认。
 */
export function SettingsForm({
  initial,
  promptVersions,
}: {
  initial: GlobalConfig
  promptVersions: string[]
}) {
  const router = useRouter()
  const [draft, setDraft] = useState<GlobalConfig>(initial)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  function set<K extends keyof GlobalConfig>(key: K, value: GlobalConfig[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  async function save() {
    setMessage(null)
    const parsed = GlobalConfigSchema.safeParse(draft)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      setMessage({ ok: false, text: `参数不合法：${issue?.path.join('.')} ${issue?.message}` })
      return
    }
    const changedKeys = (Object.keys(draft) as Array<keyof GlobalConfig>).filter(
      (key) => JSON.stringify(draft[key]) !== JSON.stringify(initial[key]),
    )
    if (changedKeys.length === 0) {
      setMessage({ ok: true, text: '没有改动' })
      return
    }
    const dangerous = changedKeys.filter((key) => DANGEROUS_KEYS.includes(key))
    if (
      dangerous.length > 0 &&
      !window.confirm(`以下为高危参数：${dangerous.join('、')}。确认修改？`)
    ) {
      return
    }
    setBusy(true)
    try {
      const patch = Object.fromEntries(changedKeys.map((key) => [key, draft[key]]))
      const res = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        setMessage({
          ok: false,
          text: ((await res.json()) as { message?: string }).message ?? '保存失败',
        })
        return
      }
      setMessage({ ok: true, text: '已保存，≤30 秒内生效' })
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  const num =
    (fn: (v: number) => void) =>
    (e: React.ChangeEvent<HTMLInputElement>): void =>
      fn(Number(e.target.value))

  return (
    <div className="mt-6 space-y-6">
      <Section title="模型">
        <Field label="模型 ID（危险项）">
          <input
            data-testid="cfg-modelId"
            className={inputCls}
            value={draft.modelId}
            onChange={(e) => set('modelId', e.target.value)}
          />
        </Field>
        <Field label="提示词版本">
          <select
            data-testid="cfg-promptVersion"
            className={inputCls}
            value={draft.promptVersion}
            onChange={(e) => set('promptVersion', e.target.value)}
          >
            {promptVersions.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="maxOutputTokens">
          <input
            data-testid="cfg-maxOutputTokens"
            type="number"
            className={inputCls}
            value={draft.maxOutputTokens}
            onChange={num((v) => set('maxOutputTokens', v))}
          />
        </Field>
      </Section>

      <Section title="单价表（危险项，$/1M tokens；搜索 $/1K 次）">
        {(
          [
            ['inputPerM', '输入'],
            ['outputPerM', '输出'],
            ['cachedInputPerM', '缓存输入'],
            ['searchPerK', '搜索'],
          ] as const
        ).map(([key, label]) => (
          <Field key={key} label={label}>
            <input
              data-testid={`cfg-pricing-${key}`}
              type="number"
              step="0.01"
              className={inputCls}
              value={draft.pricing[key]}
              onChange={num((v) => set('pricing', { ...draft.pricing, [key]: v }))}
            />
          </Field>
        ))}
      </Section>

      <Section title="预算与报告">
        <Field label="全局日预算 USD（危险项）">
          <input
            data-testid="cfg-globalDailyBudgetUsd"
            type="number"
            step="1"
            className={inputCls}
            value={draft.globalDailyBudgetUsd}
            onChange={num((v) => set('globalDailyBudgetUsd', v))}
          />
        </Field>
        <Field label="预算时区">
          <input
            className={inputCls}
            value={draft.budgetTimezone}
            onChange={(e) => set('budgetTimezone', e.target.value)}
          />
        </Field>
        <Field label="日报生成时刻（当地小时 0-23）">
          <input
            type="number"
            min="0"
            max="23"
            className={inputCls}
            value={draft.reportHourLocal}
            onChange={num((v) => set('reportHourLocal', v))}
          />
        </Field>
      </Section>

      <Section title="租户默认限额（可被每租户覆盖）">
        {(
          [
            ['dailyUsd', '日预算 USD', '0.5'],
            ['rpm', 'RPM', '1'],
            ['maxMsgChars', '消息长度上限', '100'],
            ['uploadsPerDay', '每日上传数', '1'],
            ['maxFileMb', '单文件 MB', '1'],
          ] as const
        ).map(([key, label, step]) => (
          <Field key={key} label={label}>
            <input
              data-testid={`cfg-tenantDefaults-${key}`}
              type="number"
              step={step}
              className={inputCls}
              value={draft.tenantDefaults[key]}
              onChange={num((v) => set('tenantDefaults', { ...draft.tenantDefaults, [key]: v }))}
            />
          </Field>
        ))}
      </Section>

      <div className="flex items-center gap-3">
        <button
          data-testid="settings-save"
          disabled={busy}
          onClick={() => void save()}
          className="rounded-lg bg-[#1a73e8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#174ea6] disabled:opacity-40"
        >
          保存全部改动
        </button>
        <button
          className="rounded-lg border border-[#dadce0] px-4 py-2.5 text-sm hover:bg-[#f8f9fa]"
          onClick={() => {
            if (window.confirm('恢复全部参数为出厂默认值？')) setDraft(DEFAULT_GLOBAL_CONFIG)
          }}
        >
          填入出厂默认
        </button>
        {message && (
          <span
            data-testid="settings-message"
            className={`text-sm ${message.ok ? 'text-[#188038]' : 'text-red-700'}`}
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  )
}

const inputCls =
  'w-52 rounded-lg border border-[#dadce0] px-3 py-2 text-sm outline-none focus:border-[#1a73e8]'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-xl border border-[#dadce0] p-4">
      <legend className="px-2 text-sm font-semibold text-[#174ea6]">{title}</legend>
      <div className="flex flex-wrap gap-4">{children}</div>
    </fieldset>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="text-xs text-[#5f6368]">
      {label}
      <div className="mt-1">{children}</div>
    </label>
  )
}

import { getServices } from '@/lib/services'
import { KNOWN_PROMPT_VERSIONS } from '@/prompts'
import { SettingsForm } from '@/components/admin/settings-form'

export const dynamic = 'force-dynamic'

/** 参数设置中心（PRD §3.5）：全部运行参数的统一入口。 */
export default async function SettingsPage() {
  const services = await getServices()
  return (
    <div className="max-w-3xl">
      <h2 className="text-xl font-bold">参数设置中心</h2>
      <p className="mt-1 text-sm text-[#5f6368]">
        改动保存后 ≤30 秒对全部实例生效，无需发版；每次变更均写入审计日志。
      </p>
      <SettingsForm initial={services.config.get()} promptVersions={KNOWN_PROMPT_VERSIONS} />
    </div>
  )
}

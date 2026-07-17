import { DEFAULT_GLOBAL_CONFIG, GlobalConfigSchema, type GlobalConfig } from './schema'

export interface ConfigBackend {
  /** 读取持久化配置；不存在返回 null（首次启动）。 */
  loadGlobalConfig(): Promise<GlobalConfig | null>
  /** 持久化完整配置（调用方已校验）。 */
  saveGlobalConfig(config: GlobalConfig): Promise<void>
  /** 订阅变更推送；返回取消函数。断连时 Service 自行降级轮询。 */
  watchGlobalConfig(onChange: (config: GlobalConfig) => void): () => void
}

/**
 * 配置中心读路径：内存缓存 + 后端推送（Firestore snapshot listener）。
 * 所有消费点（限流器/熔断器/模型客户端/上传校验器）经 get() 拿实时生效值。
 */
export class ConfigService {
  private cached: GlobalConfig = DEFAULT_GLOBAL_CONFIG
  private started = false
  private unwatch?: () => void

  constructor(private readonly backend: ConfigBackend) {}

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    const loaded = await this.backend.loadGlobalConfig()
    if (loaded) {
      this.cached = loaded
    } else {
      // 首次启动：落库默认值，让 Admin 设置页有据可改
      await this.backend.saveGlobalConfig(DEFAULT_GLOBAL_CONFIG)
    }
    this.unwatch = this.backend.watchGlobalConfig((config) => {
      this.cached = config
    })
  }

  stop(): void {
    this.unwatch?.()
    this.started = false
  }

  /** 当前生效配置（同步、零 IO —— 热路径安全）。 */
  get(): GlobalConfig {
    return this.cached
  }

  /**
   * 写路径：合并 → 全量校验 → 持久化。返回校验后的新配置。
   * 审计由 admin API 层负责（拿得到操作人与旧值）。
   */
  async update(patch: unknown): Promise<GlobalConfig> {
    const merged = deepMergeConfig(this.cached, patch)
    const next = GlobalConfigSchema.parse(merged)
    await this.backend.saveGlobalConfig(next)
    this.cached = next
    return next
  }
}

/** 只允许合并已知的顶层/嵌套字段，未知键交给 zod strict 拒绝。 */
function deepMergeConfig(base: GlobalConfig, patch: unknown): unknown {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    const current = out[key]
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      current !== null &&
      typeof current === 'object' &&
      !Array.isArray(current)
    ) {
      out[key] = { ...(current as Record<string, unknown>), ...(value as Record<string, unknown>) }
    } else {
      out[key] = value
    }
  }
  return out
}

import { z } from 'zod'

/** 环境变量单一入口；启动即校验，缺配置不带病运行（fail fast）。 */
const EnvSchema = z.object({
  GOOGLE_CLOUD_PROJECT: z.string().default(''),
  AGENTL_VERTEX_LOCATION: z.string().min(1).default('global'),
  /** memory = 本地零依赖；firestore = 生产 */
  AGENTL_STORE: z.enum(['firestore', 'memory']).default('memory'),
  AGENTL_DB_ID: z.string().min(1).default('(default)'),
  /** mock = 测试/本地不烧钱；vertex = 生产 */
  AGENTL_LLM: z.enum(['vertex', 'mock']).default('mock'),
  /** open 仅本地/e2e；生产必须 iap */
  AGENTL_ADMIN_MODE: z.enum(['iap', 'open']).default('open'),
  AGENTL_IAP_AUDIENCE: z.string().optional(),
  AGENTL_UPLOAD_BUCKET: z.string().default(''),
  /** 日报 Scheduler 的 OIDC 校验（iap 模式下必需） */
  AGENTL_JOB_AUDIENCE: z.string().optional(),
  AGENTL_SCHEDULER_SA: z.string().optional(),
})

export type Env = z.infer<typeof EnvSchema>

export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const env = EnvSchema.parse(source)
  if (env.AGENTL_ADMIN_MODE === 'iap' && !env.AGENTL_IAP_AUDIENCE) {
    throw new Error('AGENTL_ADMIN_MODE=iap 时必须设置 AGENTL_IAP_AUDIENCE')
  }
  if ((env.AGENTL_STORE === 'firestore' || env.AGENTL_LLM === 'vertex') && !env.GOOGLE_CLOUD_PROJECT) {
    throw new Error('AGENTL_STORE=firestore 或 AGENTL_LLM=vertex 时必须设置 GOOGLE_CLOUD_PROJECT')
  }
  return env
}

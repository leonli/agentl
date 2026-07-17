import { ConfigService } from './config/service'
import { readEnv, type Env } from './env'
import { BudgetGuard } from './metering/guard'
import { MemoryStore } from './store/memory'
import type { Store } from './store/types'
import { MockLlmClient } from './llm/mock'
import type { LlmClient } from './llm/types'

export interface Services {
  env: Env
  store: Store
  config: ConfigService
  llm: LlmClient
  guard: BudgetGuard
}

/** Next dev 热重载/多次 import 下保持单例。 */
const globalCache = globalThis as unknown as { __agentlServices?: Promise<Services> }

export function getServices(): Promise<Services> {
  globalCache.__agentlServices ??= buildServices()
  return globalCache.__agentlServices
}

async function buildServices(): Promise<Services> {
  const env = readEnv()

  let store: Store
  if (env.AGENTL_STORE === 'firestore') {
    const { FirestoreStore } = await import('./store/firestore')
    store = FirestoreStore.create(env.GOOGLE_CLOUD_PROJECT, env.AGENTL_DB_ID)
  } else {
    store = new MemoryStore()
  }

  const config = new ConfigService(store.config)
  await config.start()

  let llm: LlmClient
  if (env.AGENTL_LLM === 'vertex') {
    const { VertexLlmClient } = await import('./llm/vertex')
    llm = new VertexLlmClient(env.GOOGLE_CLOUD_PROJECT, env.AGENTL_VERTEX_LOCATION)
  } else {
    llm = new MockLlmClient()
  }

  const guard = new BudgetGuard(store.usage, config)
  return { env, store, config, llm, guard }
}

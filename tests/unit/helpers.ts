import { ConfigService } from '@/lib/config/service'
import { readEnv } from '@/lib/env'
import { BudgetGuard } from '@/lib/metering/guard'
import { MemoryStore } from '@/lib/store/memory'
import { MockLlmClient } from '@/lib/llm/mock'
import { newSlug } from '@/lib/ids'
import type { Services } from '@/lib/services'
import type { Tenant } from '@/lib/store/types'

export interface TestHarness extends Services {
  store: MemoryStore
  clock: { now: Date }
}

/** 全内存测试装配：可控时钟 + mock LLM，零网络零真实时间。 */
export async function makeHarness(): Promise<TestHarness> {
  const store = new MemoryStore()
  const config = new ConfigService(store.config)
  await config.start()
  const clock = { now: new Date('2026-07-16T03:00:00Z') }
  const guard = new BudgetGuard(store.usage, config, () => clock.now)
  return {
    env: readEnv({}),
    store,
    config,
    llm: new MockLlmClient(),
    guard,
    clock,
  }
}

export async function makeTenant(
  harness: TestHarness,
  name = 'Acme Corp',
): Promise<{ tenant: Tenant; slug: string }> {
  const slug = newSlug()
  const tenant = await harness.store.tenants.create({ name, slug })
  return { tenant, slug }
}

export async function drain<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = []
  for await (const item of gen) out.push(item)
  return out
}

import { describe, expect, it } from 'vitest'
import { ConfigService } from '@/lib/config/service'
import { DEFAULT_GLOBAL_CONFIG } from '@/lib/config/schema'
import { MemoryStore } from '@/lib/store/memory'

describe('ConfigService (配置中心读写路径)', () => {
  it('seeds defaults into the backend on first start', async () => {
    const store = new MemoryStore()
    const service = new ConfigService(store.config)
    await service.start()
    expect(service.get()).toEqual(DEFAULT_GLOBAL_CONFIG)
    expect(await store.config.loadGlobalConfig()).toEqual(DEFAULT_GLOBAL_CONFIG)
  })

  it('loads persisted config instead of defaults on restart', async () => {
    const store = new MemoryStore()
    const first = new ConfigService(store.config)
    await first.start()
    await first.update({ globalDailyBudgetUsd: 75 })
    first.stop()

    const second = new ConfigService(store.config)
    await second.start()
    expect(second.get().globalDailyBudgetUsd).toBe(75)
  })

  it('update merges nested objects (只改 pricing.inputPerM 不动其余)', async () => {
    const store = new MemoryStore()
    const service = new ConfigService(store.config)
    await service.start()
    const next = await service.update({ pricing: { inputPerM: 2.0 } })
    expect(next.pricing.inputPerM).toBe(2.0)
    expect(next.pricing.outputPerM).toBe(DEFAULT_GLOBAL_CONFIG.pricing.outputPerM)
  })

  it.each([
    ['unknown key', { notAKey: 1 }],
    ['type mismatch', { maxOutputTokens: 'lots' }],
    ['out of range', { maxOutputTokens: 1 }],
  ])('update rejects invalid patch (%s) and keeps old value', async (_label, patch) => {
    const store = new MemoryStore()
    const service = new ConfigService(store.config)
    await service.start()
    await expect(service.update(patch)).rejects.toThrow()
    expect(service.get()).toEqual(DEFAULT_GLOBAL_CONFIG)
  })

  it('picks up external backend changes via watch (≤30s 生效机制)', async () => {
    const store = new MemoryStore()
    const service = new ConfigService(store.config)
    await service.start()
    // 模拟另一实例写入
    await store.config.saveGlobalConfig({ ...DEFAULT_GLOBAL_CONFIG, globalDailyBudgetUsd: 99 })
    expect(service.get().globalDailyBudgetUsd).toBe(99)
  })
})

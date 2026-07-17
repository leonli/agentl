import { describe, expect, it } from 'vitest'
import { NotFoundError } from '@/lib/errors'
import { makeHarness, makeTenant } from './helpers'

async function seedConversation(
  h: Awaited<ReturnType<typeof makeHarness>>,
  tenantId: Parameters<typeof h.store.conversations.create>[0],
  id: string,
  userName: string,
  at: string,
) {
  await h.store.conversations.create(tenantId, { id, userName, at })
  await h.store.messages.append(tenantId, id, {
    id: `${id}-m1`,
    role: 'user',
    content: `question in ${id}`,
    ts: at,
  })
}

describe('conversations.listByUser (C 端按昵称隔离)', () => {
  it('只返回该昵称的会话,按最近活跃倒序', async () => {
    const h = await makeHarness()
    const { tenant } = await makeTenant(h)
    await seedConversation(h, tenant.id, 'convKen000000000000001', 'Ken', '2026-07-16T01:00:00Z')
    await seedConversation(h, tenant.id, 'convKen000000000000002', 'Ken', '2026-07-16T02:00:00Z')
    await seedConversation(h, tenant.id, 'convMia000000000000001', 'Mia', '2026-07-16T03:00:00Z')

    const kens = await h.store.conversations.listByUser(tenant.id, 'Ken')
    expect(kens.map((c) => c.id)).toEqual(['convKen000000000000002', 'convKen000000000000001'])

    const mias = await h.store.conversations.listByUser(tenant.id, 'Mia')
    expect(mias.map((c) => c.id)).toEqual(['convMia000000000000001'])

    expect(await h.store.conversations.listByUser(tenant.id, 'Nobody')).toEqual([])
  })

  it('不跨租户泄漏(同名用户在别的入口)', async () => {
    const h = await makeHarness()
    const { tenant: a } = await makeTenant(h, 'A')
    const { tenant: b } = await makeTenant(h, 'B')
    await seedConversation(h, a.id, 'convInA000000000000001', 'Ken', '2026-07-16T01:00:00Z')
    expect(await h.store.conversations.listByUser(b.id, 'Ken')).toEqual([])
  })
})

describe('conversations.recordTurn title (首轮提问即标题)', () => {
  it('首轮写入 title,后续轮次不覆盖', async () => {
    const h = await makeHarness()
    const { tenant } = await makeTenant(h)
    await seedConversation(h, tenant.id, 'convT00000000000000001', 'Ken', '2026-07-16T01:00:00Z')

    await h.store.conversations.recordTurn(tenant.id, 'convT00000000000000001', {
      costUsd: 0.01,
      at: '2026-07-16T01:01:00Z',
      title: '第一问',
    })
    await h.store.conversations.recordTurn(tenant.id, 'convT00000000000000001', {
      costUsd: 0.01,
      at: '2026-07-16T01:02:00Z',
    })

    const conv = await h.store.conversations.get(tenant.id, 'convT00000000000000001')
    expect(conv?.title).toBe('第一问')
    expect(conv?.turnCount).toBe(2)
  })
})

describe('conversations.delete (admin 删除会话)', () => {
  it('删除后会话与消息都不可见', async () => {
    const h = await makeHarness()
    const { tenant } = await makeTenant(h)
    await seedConversation(h, tenant.id, 'convD00000000000000001', 'Ken', '2026-07-16T01:00:00Z')

    await h.store.conversations.delete(tenant.id, 'convD00000000000000001')

    expect(await h.store.conversations.get(tenant.id, 'convD00000000000000001')).toBeNull()
    await expect(
      h.store.messages.list(tenant.id, 'convD00000000000000001'),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(await h.store.conversations.listByUser(tenant.id, 'Ken')).toEqual([])
  })

  it('删除不存在的会话抛 NotFoundError;不能跨租户删除', async () => {
    const h = await makeHarness()
    const { tenant: a } = await makeTenant(h, 'A')
    const { tenant: b } = await makeTenant(h, 'B')
    await seedConversation(h, a.id, 'convX00000000000000001', 'Ken', '2026-07-16T01:00:00Z')

    await expect(h.store.conversations.delete(a.id, 'nope')).rejects.toBeInstanceOf(NotFoundError)
    // 用 B 的租户 id 删 A 的会话 → 404(隔离防线)
    await expect(
      h.store.conversations.delete(b.id, 'convX00000000000000001'),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(await h.store.conversations.get(a.id, 'convX00000000000000001')).not.toBeNull()
  })
})

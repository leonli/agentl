import { describe, expect, it } from 'vitest'
import { runChatTurn, startConversation } from '@/lib/chat/service'
import { NotFoundError, TenantBudgetExhaustedError, ValidationError } from '@/lib/errors'
import type { LlmClient, LlmEvent, LlmRequest } from '@/lib/llm/types'
import { drain, makeHarness, makeTenant } from './helpers'

describe('startConversation (留名门)', () => {
  it('creates a conversation carrying the user name', async () => {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h)
    const { conversationId } = await startConversation(h, { slug, userName: ' Ken ' })
    const conv = await h.store.conversations.get(tenant.id, conversationId)
    expect(conv?.userName).toBe('Ken')
  })

  it('rejects empty and oversized names', async () => {
    const h = await makeHarness()
    const { slug } = await makeTenant(h)
    await expect(startConversation(h, { slug, userName: '  ' })).rejects.toBeInstanceOf(
      ValidationError,
    )
    await expect(startConversation(h, { slug, userName: 'x'.repeat(81) })).rejects.toBeInstanceOf(
      ValidationError,
    )
  })
})

describe('runChatTurn (完整问答链路)', () => {
  async function setup() {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h)
    const { conversationId } = await startConversation(h, { slug, userName: 'Ken' })
    return { h, tenant, slug, conversationId }
  }

  it('streams text, persists both messages, records cost on tenant day', async () => {
    const { h, tenant, slug, conversationId } = await setup()
    const events = await drain(
      runChatTurn(h, { slug, conversationId, message: 'GKE 到 Cloud Run 迁移要注意什么' }),
    )

    expect(events.some((e) => e.type === 'text')).toBe(true)
    expect(events.at(-1)?.type).toBe('usage')

    const messages = await h.store.messages.list(tenant.id, conversationId)
    expect(messages.map((m) => m.role)).toEqual(['user', 'model'])
    expect(messages[1]?.costUsd).toBeGreaterThan(0)

    const conv = await h.store.conversations.get(tenant.id, conversationId)
    expect(conv?.turnCount).toBe(1)

    const day = await h.store.usage.getTenantDay(tenant.id, '2026-07-16')
    expect(day.costUsd).toBeGreaterThan(0)
    expect(day.reservedUsd).toBeCloseTo(0, 6) // 已结算,无在途预扣
  })

  it('multi-turn: second question sees history (仅本对话)', async () => {
    const { h, slug, conversationId } = await setup()
    await drain(runChatTurn(h, { slug, conversationId, message: '第一问' }))
    await drain(runChatTurn(h, { slug, conversationId, message: '第二问' }))
    const messages = await h.store.messages.list(
      (await h.store.tenants.getBySlug(slug))!.id,
      conversationId,
    )
    expect(messages).toHaveLength(4)
  })

  it('rejects over-length message before any spend', async () => {
    const { h, tenant, slug, conversationId } = await setup()
    await expect(
      drain(runChatTurn(h, { slug, conversationId, message: 'x'.repeat(8001) })),
    ).rejects.toBeInstanceOf(ValidationError)
    const day = await h.store.usage.getTenantDay(tenant.id, '2026-07-16')
    expect(day.requests).toBe(0)
  })

  it('404s a foreign/unknown conversation id (归属校验)', async () => {
    const { h, slug } = await setup()
    await expect(
      drain(runChatTurn(h, { slug, conversationId: 'someoneElsesConvId00', message: 'hi' })),
    ).rejects.toBeInstanceOf(NotFoundError)
  })

  it('throws budget error BEFORE calling the model (先扣后调)', async () => {
    const { h, tenant, slug, conversationId } = await setup()
    await h.store.tenants.update(tenant.id, { limits: { dailyUsd: 0.01 } })
    let llmCalled = false
    h.llm = {
      // eslint-disable-next-line @typescript-eslint/require-await
      async *stream(): AsyncGenerator<LlmEvent> {
        llmCalled = true
        yield { type: 'text', text: 'should not happen' }
      },
    }
    await expect(
      drain(runChatTurn(h, { slug, conversationId, message: 'hello' })),
    ).rejects.toBeInstanceOf(TenantBudgetExhaustedError)
    expect(llmCalled).toBe(false)
  })

  it('on mid-stream LLM failure: refunds reservation, keeps the user message', async () => {
    const { h, tenant, slug, conversationId } = await setup()
    const failing: LlmClient = {
      // eslint-disable-next-line @typescript-eslint/require-await
      async *stream(_req: LlmRequest): AsyncGenerator<LlmEvent> {
        yield { type: 'text', text: 'partial…' }
        throw new Error('vertex 503')
      },
    }
    h.llm = failing
    await expect(
      drain(runChatTurn(h, { slug, conversationId, message: '会失败的问题' })),
    ).rejects.toThrow('vertex 503')

    const day = await h.store.usage.getTenantDay(tenant.id, '2026-07-16')
    expect(day.reservedUsd).toBeCloseTo(0, 6) // 预扣已退
    expect(day.costUsd).toBe(0)
    const messages = await h.store.messages.list(tenant.id, conversationId)
    expect(messages.map((m) => m.role)).toEqual(['user']) // 问题留痕,无半截回答
  })
})

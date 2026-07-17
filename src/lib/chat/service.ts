import { ValidationError } from '../errors'
import { effectiveLimits } from '../config/schema'
import { newConversationId } from '../ids'
import { buildTurns } from '../llm/prompt'
import type { LlmEvent } from '../llm/types'
import { ZERO_USAGE, type Usage } from '../metering/pricing'
import { getSystemPrompt } from '@/prompts'
import { resolveTenantBySlug } from '../tenancy/resolve'
import type { Attachment, Source, Tenant } from '../store/types'
import type { Services } from '../services'
import { NotFoundError } from '../errors'

export interface StartConversationInput {
  slug: string
  userName: string
  userTeam?: string
}

export async function startConversation(
  services: Services,
  input: StartConversationInput,
): Promise<{ conversationId: string }> {
  const tenant = await resolveTenantBySlug(services.store.tenants, input.slug)
  const userName = input.userName.trim()
  if (userName.length < 1 || userName.length > 80) throw new ValidationError('userName length')
  const conversationId = newConversationId()
  await services.store.conversations.create(tenant.id, {
    id: conversationId,
    userName,
    ...(input.userTeam?.trim() ? { userTeam: input.userTeam.trim().slice(0, 120) } : {}),
    at: new Date().toISOString(),
  })
  return { conversationId }
}

export interface ChatTurnInput {
  slug: string
  conversationId: string
  message: string
  attachments?: Attachment[]
}

/**
 * 一次完整问答（PRD 请求链路 ①-⑤）：
 * 租户解析 → 限额校验 → 预扣 → 流式生成 → 结算 → 落库。
 * 产出 LlmEvent 流，由 API 层转成 SSE。
 */
export async function* runChatTurn(
  services: Services,
  input: ChatTurnInput,
): AsyncGenerator<LlmEvent> {
  const tenant = await resolveTenantBySlug(services.store.tenants, input.slug)
  const config = services.config.get()
  const limits = effectiveLimits(config, tenant.limits)

  const message = input.message.trim()
  if (message.length === 0) throw new ValidationError('empty message')
  if (message.length > limits.maxMsgChars) {
    throw new ValidationError(`message exceeds ${limits.maxMsgChars} chars`)
  }

  const conversation = await services.store.conversations.get(tenant.id, input.conversationId)
  if (!conversation) throw new NotFoundError(`conversation ${input.conversationId}`)

  const history = await services.store.messages.list(tenant.id, input.conversationId)
  const isFirstTurn = history.length === 0
  const attachments = input.attachments ?? []
  const turns = buildTurns(
    history,
    message,
    attachments.map((a) => ({ gcsUri: `gs://${a.gcsPath}`, mime: a.mime })),
  )

  const inputChars = turns.reduce((sum, t) => sum + t.text.length, 0)
  const reservation = await services.guard.reserve(tenant, inputChars)

  let answer = ''
  let usage: Usage = ZERO_USAGE
  let sources: Source[] = []
  let completed = false
  try {
    const stream = services.llm.stream({
      modelId: config.modelId,
      systemPrompt: getSystemPrompt(config.promptVersion),
      turns,
      maxOutputTokens: config.maxOutputTokens,
      enableSearch: true,
    })
    for await (const event of stream) {
      if (event.type === 'text') answer += event.text
      else if (event.type === 'sources') sources = event.sources
      else usage = event.usage
      yield event
    }
    completed = true
  } finally {
    // 失败也结算：usage 为 ZERO 时等价于全额退回预扣
    const actualUsd = await services.guard.settle(tenant, reservation, usage)
    await persistTurn(services, tenant, input.conversationId, {
      question: message,
      attachments,
      // 中途失败不落半截回答（问题留痕便于日报分析,客户重试即可）
      answer: completed ? answer : '',
      sources,
      usage,
      actualUsd,
      model: config.modelId,
      isFirstTurn,
    })
  }
}

async function persistTurn(
  services: Services,
  tenant: Tenant,
  conversationId: string,
  turn: {
    question: string
    attachments: Attachment[]
    answer: string
    sources: Source[]
    usage: Usage
    actualUsd: number
    model: string
    isFirstTurn: boolean
  },
): Promise<void> {
  const now = new Date().toISOString()
  await services.store.messages.append(tenant.id, conversationId, {
    id: `${now}-user`,
    role: 'user',
    content: turn.question,
    ts: now,
    ...(turn.attachments.length > 0 ? { attachments: turn.attachments } : {}),
  })
  if (turn.answer.length > 0) {
    await services.store.messages.append(tenant.id, conversationId, {
      id: `${now}-model`,
      role: 'model',
      content: turn.answer,
      ts: new Date().toISOString(),
      model: turn.model,
      usage: turn.usage,
      costUsd: turn.actualUsd,
      ...(turn.sources.length > 0 ? { sources: turn.sources } : {}),
    })
  }
  await services.store.conversations.recordTurn(tenant.id, conversationId, {
    costUsd: turn.actualUsd,
    at: now,
    ...(turn.isFirstTurn ? { title: turn.question.slice(0, 40) } : {}),
  })
}

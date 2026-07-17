import { MAX_CONTEXT_CHARS } from '../constants'
import type { StoredMessage } from '../store/types'
import type { ChatAttachmentInput, ChatTurn } from './types'

/**
 * 组装送入模型的多轮 contents：仅本对话历史（多租户隔离的架构保证），
 * 超出字符预算从最旧轮次截断；system prompt 永远走独立通道，不在这里拼接。
 */
export function buildTurns(
  history: StoredMessage[],
  newMessage: string,
  attachments: ChatAttachmentInput[] = [],
): ChatTurn[] {
  const turns: ChatTurn[] = history.map((message) => ({
    role: message.role,
    text: message.content,
    ...(message.attachments && message.attachments.length > 0
      ? {
          attachments: message.attachments.map((a) => ({
            gcsUri: `gs://${a.gcsPath}`,
            mime: a.mime,
          })),
        }
      : {}),
  }))
  turns.push({
    role: 'user',
    text: newMessage,
    ...(attachments.length > 0 ? { attachments } : {}),
  })

  // 从尾部向前累计字符预算；最新的用户消息永远保留
  let budget = MAX_CONTEXT_CHARS
  const kept: ChatTurn[] = []
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i] as ChatTurn
    budget -= turn.text.length
    if (budget < 0 && kept.length > 0) break
    kept.unshift(turn)
  }

  // Gemini contents 需以 user 轮开头：截断后若首位是 model，丢弃之
  while (kept.length > 0 && (kept[0] as ChatTurn).role === 'model') kept.shift()
  return kept
}

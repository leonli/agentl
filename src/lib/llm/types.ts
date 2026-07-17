import type { Usage } from '../metering/pricing'
import type { Source } from '../store/types'

export interface ChatAttachmentInput {
  gcsUri: string
  mime: string
}

export interface ChatTurn {
  role: 'user' | 'model'
  text: string
  attachments?: ChatAttachmentInput[]
}

export interface LlmRequest {
  modelId: string
  systemPrompt: string
  turns: ChatTurn[]
  maxOutputTokens: number
  enableSearch: boolean
}

export type LlmEvent =
  | { type: 'text'; text: string }
  | { type: 'sources'; sources: Source[] }
  | { type: 'usage'; usage: Usage }

export interface LlmClient {
  stream(request: LlmRequest): AsyncGenerator<LlmEvent>
}

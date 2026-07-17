import { z } from 'zod'
import { runChatTurn } from '@/lib/chat/service'
import { toErrorResponse } from '@/lib/api/http'
import { getServices } from '@/lib/services'
import type { LlmEvent } from '@/lib/llm/types'
import { AppError } from '@/lib/errors'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'
export const maxDuration = 300

const ChatSchema = z.object({
  slug: z.string().min(10).max(64),
  conversationId: z.string().min(10).max(64),
  message: z.string().min(1).max(100_000), // 真上限按租户生效值在 service 层校验
  attachments: z
    .array(
      z.object({
        fileId: z.string().min(1).max(64),
        name: z.string().min(1).max(255),
        mime: z.string().min(1).max(100),
        sizeBytes: z.number().int().min(1),
        gcsPath: z.string().min(1).max(1024),
        sha256: z.string().min(1).max(128),
      }),
    )
    .max(5)
    .optional(),
})

const encoder = new TextEncoder()
const sse = (payload: unknown): Uint8Array => encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)

/**
 * SSE 流式问答。限流/预算/校验类错误发生在首个事件之前 → 返回真实 4xx；
 * 流中途出错 → SSE error 事件（HTTP 已是 200）。
 */
export async function POST(req: Request): Promise<Response> {
  let generator: AsyncGenerator<LlmEvent>
  let first: IteratorResult<LlmEvent>
  try {
    const body = ChatSchema.parse(await req.json())
    const services = await getServices()
    generator = runChatTurn(services, body)
    first = await generator.next()
  } catch (err) {
    return toErrorResponse(err)
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        try {
          if (!first.done) controller.enqueue(sse(first.value))
          for await (const event of generator) controller.enqueue(sse(event))
          controller.enqueue(sse({ type: 'done' }))
        } catch (err) {
          const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR'
          const message = err instanceof AppError ? err.publicMessage : '回答中断，请重试'
          log.error('chat stream error', { code, detail: (err as Error).message })
          controller.enqueue(sse({ type: 'error', code, message }))
        } finally {
          controller.close()
        }
      })()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}

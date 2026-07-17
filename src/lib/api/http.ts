import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { AppError } from '../errors'
import { ERROR_CODES } from '../constants'
import { log } from '../logger'

export interface ErrorEnvelope {
  code: string
  message: string
  requestId: string
}

/** AppError/ZodError → 统一错误信封；内部细节只进日志。 */
export function toErrorResponse(err: unknown, requestId: string = randomUUID()): NextResponse {
  if (err instanceof ZodError) {
    log.warn('validation error', { requestId, detail: err.issues.map((i) => i.path.join('.')).join(',') })
    return NextResponse.json(
      { code: ERROR_CODES.VALIDATION, message: '请求参数不合法', requestId } satisfies ErrorEnvelope,
      { status: 400 },
    )
  }
  if (err instanceof AppError) {
    log.warn('app error', { requestId, code: err.code, detail: err.message })
    return NextResponse.json(
      { code: err.code, message: err.publicMessage, requestId } satisfies ErrorEnvelope,
      { status: err.httpStatus },
    )
  }
  log.error('unhandled error', { requestId, detail: (err as Error)?.message })
  return NextResponse.json(
    { code: ERROR_CODES.INTERNAL, message: '服务暂时不可用，请稍后再试', requestId } satisfies ErrorEnvelope,
    { status: 500 },
  )
}

/** 路由处理器包装：统一 try/catch + requestId。 */
export function withErrorHandling(
  handler: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    try {
      return await handler(req)
    } catch (err) {
      return toErrorResponse(err)
    }
  }
}

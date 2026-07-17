import { toErrorResponse } from './http'
import { requireAdmin } from '../admin/auth'
import { getServices, type Services } from '../services'

/**
 * Admin 路由包装：IAP JWT 应用层二次校验（LB 层 IAP 是第一道）+ 错误信封。
 * handler 拿到已鉴权的 actor（email）用于审计。
 */
export function withAdmin<C>(
  handler: (req: Request, ctx: C, services: Services, actor: string) => Promise<Response>,
): (req: Request, ctx: C) => Promise<Response> {
  return async (req: Request, ctx: C) => {
    try {
      const services = await getServices()
      const actor = await requireAdmin(req.headers, services.env)
      return await handler(req, ctx, services, actor)
    } catch (err) {
      return toErrorResponse(err)
    }
  }
}

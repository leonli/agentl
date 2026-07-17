import { NextResponse } from 'next/server'
import { OAuth2Client } from 'google-auth-library'
import { withErrorHandling } from '@/lib/api/http'
import { ForbiddenError } from '@/lib/errors'
import { generateDailyReport } from '@/lib/report/generate'
import { getServices } from '@/lib/services'

export const runtime = 'nodejs'
export const maxDuration = 300

const oidcClient = new OAuth2Client()

/**
 * Cloud Scheduler 触发入口（每日 08:00 SGT，OIDC 鉴权）。
 * Scheduler 从公网经 LB 进来，应用层校验 Google 签发的 OIDC token：
 * audience = 本端点 URL，email = 专用 scheduler SA。open 模式（本地/e2e）放行。
 */
export const POST = withErrorHandling(async (req) => {
  const services = await getServices()
  const env = services.env

  if (env.AGENTL_ADMIN_MODE !== 'open') {
    const bearer = req.headers.get('authorization')?.replace(/^Bearer /i, '')
    if (!bearer) throw new ForbiddenError('missing scheduler OIDC token')
    if (!env.AGENTL_JOB_AUDIENCE || !env.AGENTL_SCHEDULER_SA) {
      throw new ForbiddenError('job auth not configured')
    }
    try {
      const ticket = await oidcClient.verifyIdToken({
        idToken: bearer,
        audience: env.AGENTL_JOB_AUDIENCE,
      })
      const payload = ticket.getPayload()
      if (payload?.email !== env.AGENTL_SCHEDULER_SA || payload.email_verified !== true) {
        throw new Error(`unexpected caller ${payload?.email ?? 'unknown'}`)
      }
    } catch (err) {
      throw new ForbiddenError(`scheduler OIDC verification failed: ${(err as Error).message}`)
    }
  }

  const result = await generateDailyReport(services)
  return NextResponse.json({ date: result.date, ok: true })
})

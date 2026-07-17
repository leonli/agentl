import { OAuth2Client } from 'google-auth-library'
import { ForbiddenError } from '../errors'
import type { Env } from '../env'

const IAP_ISSUER = 'https://cloud.google.com/iap'
const client = new OAuth2Client()
let cachedKeys: { pubkeys: Record<string, string> } | undefined

/**
 * Admin 双重防线的应用层一半（架构文档 §4.1）：
 * LB 层 IAP 挡完之后，这里再验一次签名头，防 ingress 被绕过时裸奔。
 */
export async function requireAdmin(headers: Headers, env: Env): Promise<string> {
  if (env.AGENTL_ADMIN_MODE === 'open') return 'dev-admin@localhost'

  const assertion = headers.get('x-goog-iap-jwt-assertion')
  if (!assertion) throw new ForbiddenError('missing IAP assertion header')
  const audience = env.AGENTL_IAP_AUDIENCE
  if (!audience) throw new ForbiddenError('IAP audience not configured')

  try {
    const keys = cachedKeys ?? (cachedKeys = await client.getIapPublicKeys())
    const ticket = await client.verifySignedJwtWithCertsAsync(
      assertion,
      keys.pubkeys,
      audience,
      [IAP_ISSUER],
    )
    const email = ticket.getPayload()?.email
    if (!email) throw new ForbiddenError('IAP token has no email')
    return email
  } catch (err) {
    cachedKeys = undefined // 失败重取公钥（轮换场景）
    if (err instanceof ForbiddenError) throw err
    throw new ForbiddenError(`IAP verification failed: ${(err as Error).message}`)
  }
}

import { z } from 'zod'
import { withErrorHandling } from '@/lib/api/http'
import { NotFoundError } from '@/lib/errors'
import { getServices } from '@/lib/services'
import { resolveTenantBySlug } from '@/lib/tenancy/resolve'
import { getUploadStorage } from '@/lib/uploads/storage'

export const runtime = 'nodejs'

const QuerySchema = z.object({
  slug: z.string().min(10).max(64),
  conversationId: z.string().min(10).max(64),
  fileId: z.string().min(1).max(64),
})

/**
 * 文件回看代理（架构 §4.5）：仅同对话内可取，应用代理下发，
 * attachment + nosniff 杜绝"下载即执行"。客户端永不直连 GCS。
 */
export const GET = withErrorHandling(async (req) => {
  const url = new URL(req.url)
  const params = QuerySchema.parse({
    slug: url.searchParams.get('slug'),
    conversationId: url.searchParams.get('conversationId'),
    fileId: url.searchParams.get('fileId'),
  })

  const services = await getServices()
  const tenant = await resolveTenantBySlug(services.store.tenants, params.slug)
  const messages = await services.store.messages.list(tenant.id, params.conversationId)
  const attachment = messages
    .flatMap((m) => m.attachments ?? [])
    .find((a) => a.fileId === params.fileId)
  if (!attachment) throw new NotFoundError(`attachment ${params.fileId}`)

  const storage = getUploadStorage(services.env.AGENTL_UPLOAD_BUCKET)
  const relativePath = attachment.gcsPath.split('/').slice(1).join('/')
  const file = await storage.read(relativePath)

  return new Response(new Uint8Array(file.buffer), {
    headers: {
      'Content-Type': file.mime,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
})

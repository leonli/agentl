import { z } from 'zod'
import { withAdmin } from '@/lib/api/admin'
import { NotFoundError } from '@/lib/errors'
import { requireTenantById } from '@/lib/tenancy/resolve'
import { getUploadStorage } from '@/lib/uploads/storage'

export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string }> }

const QuerySchema = z.object({
  conversationId: z.string().min(10).max(64),
  fileId: z.string().min(1).max(64),
})

/**
 * Admin 附件下载代理：与 C 端 /api/files 同样的安全姿势
 * （仅经消息元数据寻址、attachment + nosniff、永不直连 GCS），
 * 但走 tenant id + IAP 鉴权，暂停/回收的入口 admin 也能取证。
 */
export const GET = withAdmin<Ctx>(async (req, ctx, services) => {
  const { id } = await ctx.params
  const url = new URL(req.url)
  const params = QuerySchema.parse({
    conversationId: url.searchParams.get('conversationId'),
    fileId: url.searchParams.get('fileId'),
  })

  const tenant = await requireTenantById(services.store.tenants, id)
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

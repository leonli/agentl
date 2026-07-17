import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorHandling } from '@/lib/api/http'
import { effectiveLimits } from '@/lib/config/schema'
import { UploadRejectedError, ValidationError, NotFoundError } from '@/lib/errors'
import { newFileId } from '@/lib/ids'
import { dayKey } from '@/lib/metering/pricing'
import { getServices } from '@/lib/services'
import { resolveTenantBySlug } from '@/lib/tenancy/resolve'
import { getUploadStorage } from '@/lib/uploads/storage'
import { validateUpload } from '@/lib/uploads/validate'
import type { Attachment } from '@/lib/store/types'

export const runtime = 'nodejs'

const FieldsSchema = z.object({
  slug: z.string().min(10).max(64),
  conversationId: z.string().min(10).max(64),
})

/** 上传链路（架构 §4.5）：白名单+魔数 → 每日限额 → 租户前缀路径 → 只存不执行。 */
export const POST = withErrorHandling(async (req) => {
  const form = await req.formData()
  const fields = FieldsSchema.parse({
    slug: form.get('slug'),
    conversationId: form.get('conversationId'),
  })
  const file = form.get('file')
  if (!(file instanceof File)) throw new ValidationError('missing file')

  const services = await getServices()
  const tenant = await resolveTenantBySlug(services.store.tenants, fields.slug)
  const conversation = await services.store.conversations.get(tenant.id, fields.conversationId)
  if (!conversation) throw new NotFoundError('conversation for upload')

  const config = services.config.get()
  const limits = effectiveLimits(config, tenant.limits)

  const day = dayKey(new Date(), config.budgetTimezone)
  const today = await services.store.usage.getTenantDay(tenant.id, day)
  if (today.uploads + 1 > limits.uploadsPerDay) {
    throw new UploadRejectedError(`今日上传数已达上限（${limits.uploadsPerDay} 个/天）`)
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const { extension, mime } = validateUpload(
    { fileName: file.name, sizeBytes: buffer.length, head: buffer.subarray(0, 64) },
    limits,
  )

  const fileId = newFileId()
  const path = `tenants/${tenant.id}/${fields.conversationId}/${fileId}.${extension}`
  const storage = getUploadStorage(services.env.AGENTL_UPLOAD_BUCKET)
  await storage.save(path, buffer, mime)
  await services.store.usage.recordUpload(tenant.id, day)

  const attachment: Attachment = {
    fileId,
    name: file.name.slice(0, 255),
    mime,
    sizeBytes: buffer.length,
    gcsPath: storage.fullPath(path),
    sha256: createHash('sha256').update(buffer).digest('hex'),
  }
  return NextResponse.json(attachment)
})

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { startConversation } from '@/lib/chat/service'
import { withErrorHandling } from '@/lib/api/http'
import { getServices } from '@/lib/services'
import { resolveTenantBySlug } from '@/lib/tenancy/resolve'
import { NotFoundError } from '@/lib/errors'

export const runtime = 'nodejs'

const CreateSchema = z.object({
  slug: z.string().min(10).max(64),
  userName: z.string().min(1).max(80),
  userTeam: z.string().max(120).optional(),
})

export const POST = withErrorHandling(async (req) => {
  const body = CreateSchema.parse(await req.json())
  const services = await getServices()
  const result = await startConversation(services, body)
  return NextResponse.json(result)
})

/**
 * GET /api/conversations
 * - ?slug=…&id=…        → 单个会话的消息（刷新恢复 / 分享链接直达；convId 不可猜）
 * - ?slug=…&userName=…  → 该用户名下的会话列表（同入口按昵称隔离，只见自己的）
 */
export const GET = withErrorHandling(async (req) => {
  const url = new URL(req.url)
  const services = await getServices()
  const slug = z.string().min(10).max(64).parse(url.searchParams.get('slug'))
  const tenant = await resolveTenantBySlug(services.store.tenants, slug)

  const id = url.searchParams.get('id')
  if (id !== null) {
    const convId = z.string().min(10).max(64).parse(id)
    const conversation = await services.store.conversations.get(tenant.id, convId)
    if (!conversation) throw new NotFoundError()
    const messages = await services.store.messages.list(tenant.id, convId)
    return NextResponse.json({
      conversation: { id: conversation.id, userName: conversation.userName },
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
        sources: m.sources ?? [],
        attachments: (m.attachments ?? []).map((a) => ({ fileId: a.fileId, name: a.name })),
      })),
    })
  }

  const userName = z.string().min(1).max(80).parse(url.searchParams.get('userName'))
  const conversations = await services.store.conversations.listByUser(tenant.id, userName)
  return NextResponse.json({
    conversations: conversations.map((c) => ({
      id: c.id,
      title: c.title ?? '新对话',
      lastActiveAt: c.lastActiveAt,
    })),
  })
})

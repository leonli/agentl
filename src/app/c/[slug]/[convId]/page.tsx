import { notFound } from 'next/navigation'
import { AppError, NotFoundError } from '@/lib/errors'
import { getServices } from '@/lib/services'
import { resolveTenantBySlug } from '@/lib/tenancy/resolve'
import { ChatApp } from '@/components/chat/chat-app'

export const dynamic = 'force-dynamic'

/**
 * 会话直达链接（客户互相分享用）：/c/{slug}/{convId}。
 * 服务端只验 slug；convId 由客户端加载（不存在则回落到留名门并提示）。
 */
export default async function ConversationPage({
  params,
}: {
  params: Promise<{ slug: string; convId: string }>
}) {
  const { slug, convId } = await params
  const services = await getServices()
  try {
    const tenant = await resolveTenantBySlug(services.store.tenants, slug)
    return <ChatApp slug={slug} tenantName={tenant.name} initialConversationId={convId} />
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    if (err instanceof AppError) {
      return (
        <main className="flex min-h-screen items-center justify-center px-6">
          <p className="text-center text-lg text-[#5f6368]" data-testid="entry-blocked">
            {err.publicMessage}
          </p>
        </main>
      )
    }
    throw err
  }
}

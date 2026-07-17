import { notFound } from 'next/navigation'
import { AppError, NotFoundError } from '@/lib/errors'
import { getServices } from '@/lib/services'
import { resolveTenantBySlug } from '@/lib/tenancy/resolve'
import { ChatApp } from '@/components/chat/chat-app'

export const dynamic = 'force-dynamic'

/** 客户专属入口：服务端先验 slug（404/暂停在这里挡住，不渲染任何 UI 细节）。 */
export default async function TenantChatPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const services = await getServices()
  try {
    const tenant = await resolveTenantBySlug(services.store.tenants, slug)
    return <ChatApp slug={slug} tenantName={tenant.name} />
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

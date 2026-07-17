import Link from 'next/link'
import { NotFoundError } from '@/lib/errors'
import { getServices } from '@/lib/services'
import { requireTenantById } from '@/lib/tenancy/resolve'
import { Markdown } from '@/components/chat/markdown'

export const dynamic = 'force-dynamic'

/** 对话查看器（PRD A4）：admin 可读全部消息原文，含用量与来源。 */
export default async function ConversationViewer({
  params,
}: {
  params: Promise<{ id: string; convId: string }>
}) {
  const { id, convId } = await params
  const services = await getServices()
  const tenant = await requireTenantById(services.store.tenants, id)
  const conversation = await services.store.conversations.get(tenant.id, convId)
  if (!conversation) throw new NotFoundError()
  const messages = await services.store.messages.list(tenant.id, convId)

  return (
    <div className="max-w-3xl">
      <p className="text-xs text-[#5f6368]">
        <Link href="/admin/tenants" className="text-[#1a73e8] hover:underline">
          客户入口
        </Link>{' '}
        /{' '}
        <Link href={`/admin/tenants/${tenant.id}`} className="text-[#1a73e8] hover:underline">
          {tenant.name}
        </Link>{' '}
        / {conversation.userName} 的对话
      </p>
      <h2 className="mt-1 text-xl font-bold">
        {conversation.userName}
        {conversation.userTeam && <span className="ml-2 text-sm font-normal text-[#5f6368]">{conversation.userTeam}</span>}
        <span className="ml-3 text-sm font-normal text-[#5f6368]">
          {conversation.turnCount} 轮 · ${conversation.costUsd.toFixed(3)}
        </span>
      </h2>

      <ul className="mt-6 space-y-4">
        {messages.map((message) => (
          <li key={message.id}>
            {message.role === 'user' ? (
              <div className="rounded-xl bg-[#e8f0fe] px-4 py-3">
                <p className="text-xs font-medium text-[#174ea6]">{conversation.userName}</p>
                <p className="mt-1 whitespace-pre-wrap">{message.content}</p>
                {message.attachments && message.attachments.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {message.attachments.map((a) => (
                      <a
                        key={a.fileId}
                        data-testid="admin-attachment"
                        className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2 py-1 text-xs text-[#174ea6] hover:underline"
                        href={`/api/admin/tenants/${tenant.id}/files?conversationId=${encodeURIComponent(convId)}&fileId=${encodeURIComponent(a.fileId)}`}
                      >
                        📎 {a.name}
                        <span className="text-[#9aa0a6]">({(a.sizeBytes / 1024).toFixed(0)} KB)</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-[#dadce0] px-4 py-3">
                <p className="text-xs font-medium text-[#5f6368]">
                  L · {message.model ?? ''}
                  {message.usage &&
                    ` · ${message.usage.inputTokens}/${message.usage.outputTokens} tok · $${(message.costUsd ?? 0).toFixed(4)}`}
                </p>
                <Markdown content={message.content} />
                {message.sources && message.sources.length > 0 && (
                  <p className="mt-1 text-xs text-[#5f6368]">
                    来源：{message.sources.map((s) => s.title).join('、')}
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

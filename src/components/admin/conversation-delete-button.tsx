'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

/** 删除会话（连消息带附件），二次确认 + 失败提示。 */
export function ConversationDeleteButton({
  tenantId,
  conversationId,
  userName,
}: {
  tenantId: string
  conversationId: string
  userName: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function remove() {
    if (!window.confirm(`删除 ${userName} 的这个会话？消息与附件将一并删除，不可恢复。`)) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/conversations/${conversationId}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        window.alert('删除失败，请重试')
        return
      }
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      data-testid="delete-conversation-btn"
      disabled={busy}
      className="text-[#c5221f] hover:underline disabled:opacity-40"
      onClick={() => void remove()}
    >
      {busy ? '删除中…' : '删除'}
    </button>
  )
}

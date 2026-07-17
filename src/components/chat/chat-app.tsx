'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Markdown } from './markdown'
import {
  IconChat,
  IconCheck,
  IconClose,
  IconMoon,
  IconPaperclip,
  IconPlus,
  IconSend,
  IconShare,
  IconSun,
  LMark,
} from './icons'

interface UiSource {
  title: string
  uri: string
}
interface UiAttachment {
  fileId: string
  name: string
  mime: string
  sizeBytes: number
  gcsPath: string
  sha256: string
}
interface UiMessage {
  role: 'user' | 'model'
  content: string
  sources?: UiSource[]
  attachments?: { fileId: string; name: string }[]
}
interface ConversationItem {
  id: string
  title: string
  lastActiveAt: string
}

type Theme = 'light' | 'dark'

const nameKey = (slug: string) => `agentl:${slug}:name`
const THEME_KEY = 'agentl:theme'

function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'dark' || saved === 'light') return saved
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function ChatApp({
  slug,
  tenantName,
  initialConversationId,
}: {
  slug: string
  tenantName: string
  initialConversationId?: string
}) {
  const [theme, setTheme] = useState<Theme>('light')
  const [userName, setUserName] = useState('')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [conversations, setConversations] = useState<ConversationItem[]>([])
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [input, setInput] = useState('')
  const [pendingFiles, setPendingFiles] = useState<UiAttachment[]>([])
  const [streaming, setStreaming] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [shared, setShared] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [booting, setBooting] = useState(Boolean(initialConversationId))
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setTheme(loadTheme())
    setUserName(localStorage.getItem(nameKey(slug)) ?? '')
  }, [slug])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streaming])

  // —— 按昵称拉取"我的对话"（服务端隔离：只回该名字的会话） ——
  const refreshConversations = useCallback(
    async (name: string) => {
      if (!name.trim()) {
        setConversations([])
        return
      }
      const res = await fetch(
        `/api/conversations?slug=${encodeURIComponent(slug)}&userName=${encodeURIComponent(name.trim())}`,
      )
      if (res.ok) {
        const data = (await res.json()) as { conversations: ConversationItem[] }
        setConversations(data.conversations)
      }
    },
    [slug],
  )

  useEffect(() => {
    if (conversationId) return
    const timer = setTimeout(() => void refreshConversations(userName), 350)
    return () => clearTimeout(timer)
  }, [userName, conversationId, refreshConversations])

  // —— 分享链接直达：/c/{slug}/{convId} ——
  const openConversation = useCallback(
    async (id: string) => {
      setError(null)
      const res = await fetch(
        `/api/conversations?slug=${encodeURIComponent(slug)}&id=${encodeURIComponent(id)}`,
      )
      if (!res.ok) {
        setBooting(false)
        setError(res.status === 404 ? '这个会话不存在或已被删除' : `请求失败 (${res.status})`)
        window.history.replaceState(null, '', `/c/${slug}`)
        return
      }
      const data = (await res.json()) as { messages: UiMessage[] }
      setConversationId(id)
      setMessages(data.messages)
      setBooting(false)
      window.history.replaceState(null, '', `/c/${slug}/${id}`)
    },
    [slug],
  )

  useEffect(() => {
    if (initialConversationId) void openConversation(initialConversationId)
  }, [initialConversationId, openConversation])

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      /* 隐私模式下存不了就算了 */
    }
  }

  async function readError(res: Response): Promise<string> {
    try {
      const body = (await res.json()) as { message?: string }
      return body.message ?? `请求失败 (${res.status})`
    } catch {
      return `请求失败 (${res.status})`
    }
  }

  async function startConversation(name: string) {
    setError(null)
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, userName: name }),
    })
    if (!res.ok) {
      setError(await readError(res))
      return
    }
    const { conversationId: id } = (await res.json()) as { conversationId: string }
    localStorage.setItem(nameKey(slug), name)
    setConversationId(id)
    setMessages([])
    window.history.replaceState(null, '', `/c/${slug}/${id}`)
  }

  function newConversation() {
    setConversationId(null)
    setMessages([])
    setError(null)
    window.history.replaceState(null, '', `/c/${slug}`)
    void refreshConversations(userName)
  }

  async function shareConversation() {
    if (!conversationId) return
    const url = `${window.location.origin}/c/${slug}/${conversationId}`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      // clipboard API 被权限策略拒绝时的降级(旧浏览器/嵌入 webview)
      const ta = document.createElement('textarea')
      ta.value = url
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setShared(true)
    setTimeout(() => setShared(false), 2000)
  }

  async function handleUpload(file: File) {
    if (!conversationId) return
    setUploading(true)
    setError(null)
    try {
      const form = new FormData()
      form.set('slug', slug)
      form.set('conversationId', conversationId)
      form.set('file', file)
      const res = await fetch('/api/upload', { method: 'POST', body: form })
      if (!res.ok) {
        setError(await readError(res))
        return
      }
      const attachment = (await res.json()) as UiAttachment
      setPendingFiles((prev) => [...prev, attachment].slice(0, 5))
    } finally {
      setUploading(false)
    }
  }

  async function send() {
    const message = input.trim()
    if (!message || !conversationId || streaming) return
    setError(null)
    setInput('')
    const attachments = pendingFiles
    setPendingFiles([])
    setMessages((prev) => [
      ...prev,
      {
        role: 'user',
        content: message,
        attachments: attachments.map((a) => ({ fileId: a.fileId, name: a.name })),
      },
      { role: 'model', content: '' },
    ])
    setStreaming(true)

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          conversationId,
          message,
          ...(attachments.length > 0 ? { attachments } : {}),
        }),
      })
      if (!res.ok || !res.body) {
        const text = await readError(res)
        setMessages((prev) => prev.slice(0, -1))
        setError(text)
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const frames = buffer.split('\n\n')
        buffer = frames.pop() ?? ''
        for (const frame of frames) {
          const line = frame.trim()
          if (!line.startsWith('data: ')) continue
          const event = JSON.parse(line.slice(6)) as
            | { type: 'text'; text: string }
            | { type: 'sources'; sources: UiSource[] }
            | { type: 'usage' }
            | { type: 'done' }
            | { type: 'error'; message: string }
          if (event.type === 'text') {
            setMessages((prev) => {
              const next = [...prev]
              const last = next[next.length - 1]
              if (last?.role === 'model') {
                next[next.length - 1] = { ...last, content: last.content + event.text }
              }
              return next
            })
          } else if (event.type === 'sources') {
            setMessages((prev) => {
              const next = [...prev]
              const last = next[next.length - 1]
              if (last?.role === 'model') next[next.length - 1] = { ...last, sources: event.sources }
              return next
            })
          } else if (event.type === 'error') {
            setError(event.message)
          }
        }
      }
    } catch {
      setError('网络中断，请重试')
    } finally {
      setStreaming(false)
      setMessages((prev) => prev.filter((m, i) => !(i === prev.length - 1 && m.role === 'model' && m.content === '')))
    }
  }

  const shell = `${theme === 'dark' ? 'dark ' : ''}min-h-screen bg-white text-[#202124] transition-colors dark:bg-[#131314] dark:text-[#e8eaed]`

  const themeToggle = (
    <button
      data-testid="theme-toggle"
      aria-label={theme === 'dark' ? '切换到浅色' : '切换到深色'}
      className="rounded-full p-2 text-[#5f6368] hover:bg-[#f1f3f4] dark:text-[#9aa0a6] dark:hover:bg-[#2d2e30]"
      onClick={toggleTheme}
    >
      {theme === 'dark' ? <IconSun /> : <IconMoon />}
    </button>
  )

  // —— 分享链接加载中 ——
  if (booting) {
    return (
      <div className={shell}>
        <main className="flex min-h-screen items-center justify-center">
          <p className="text-sm text-[#5f6368] dark:text-[#9aa0a6]">会话加载中…</p>
        </main>
      </div>
    )
  }

  // —— 留名门：每个新对话都要留名（PRD C2），名字预填 ——
  if (!conversationId) {
    return (
      <div className={shell}>
        <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-10">
          <div className="flex items-start justify-between">
            <LMark size={48} />
            {themeToggle}
          </div>
          <h1 className="mt-5 text-[28px] leading-tight font-medium">
            你好，我是 <span className="text-[#1a73e8] dark:text-[#8ab4f8]">L</span>
          </h1>
          <p className="mt-1 text-[15px] text-[#5f6368] dark:text-[#9aa0a6]">谷歌云智能架构师</p>
          <p className="mt-4 text-sm text-[#5f6368] dark:text-[#9aa0a6]">
            {tenantName} 专属通道 · 云架构 / 迁移 / AI / 安全，任何语言都可以问
          </p>
          {error && (
            <p
              className="mt-4 rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
              data-testid="error-banner"
            >
              {error}
            </p>
          )}
          <form
            className="mt-7 flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (userName.trim()) void startConversation(userName.trim())
            }}
          >
            <input
              data-testid="name-input"
              className="rounded-2xl border border-[#dadce0] bg-transparent px-5 py-3.5 outline-none focus:border-[#1a73e8] dark:border-[#3c4043] dark:focus:border-[#8ab4f8]"
              placeholder="怎么称呼你？（必填）"
              value={userName}
              maxLength={80}
              onChange={(e) => setUserName(e.target.value)}
            />
            <button
              data-testid="start-btn"
              type="submit"
              disabled={!userName.trim()}
              className="flex items-center justify-center gap-2 rounded-2xl bg-[#1a73e8] py-3.5 font-medium text-white transition hover:bg-[#174ea6] disabled:opacity-40 dark:bg-[#8ab4f8] dark:text-[#131314] dark:hover:bg-[#aecbfa]"
            >
              <IconPlus width={18} height={18} />
              开始新对话
            </button>
          </form>
          {conversations.length > 0 && (
            <div className="mt-9">
              <p className="text-xs font-medium tracking-wide text-[#5f6368] uppercase dark:text-[#9aa0a6]">
                {userName.trim()} 的对话
              </p>
              <ul className="mt-2 space-y-1">
                {conversations.map((c) => (
                  <li key={c.id}>
                    <button
                      data-testid="conversation-item"
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-[#202124] hover:bg-[#f1f3f4] dark:text-[#e8eaed] dark:hover:bg-[#2d2e30]"
                      onClick={() => void openConversation(c.id)}
                    >
                      <IconChat
                        width={16}
                        height={16}
                        className="shrink-0 text-[#5f6368] dark:text-[#9aa0a6]"
                      />
                      <span className="truncate">{c.title}</span>
                      <span className="ml-auto shrink-0 text-xs text-[#9aa0a6]">
                        {c.lastActiveAt.slice(5, 10)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </main>
      </div>
    )
  }

  return (
    <div className={shell}>
      <main className="mx-auto flex h-dvh max-w-3xl flex-col px-3 sm:px-4">
        <header className="flex items-center gap-2 border-b border-[#dadce0] py-2.5 sm:py-3 dark:border-[#3c4043]">
          <LMark size={30} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{tenantName}</p>
            <p className="truncate text-xs text-[#5f6368] dark:text-[#9aa0a6]">{userName}</p>
          </div>
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            <button
              data-testid="share-btn"
              aria-label="复制会话链接"
              title="复制会话链接,分享给同事"
              className="flex items-center gap-1.5 rounded-full p-2 text-[#5f6368] hover:bg-[#f1f3f4] sm:px-3 dark:text-[#9aa0a6] dark:hover:bg-[#2d2e30]"
              onClick={() => void shareConversation()}
            >
              {shared ? (
                <IconCheck width={18} height={18} className="text-[#188038] dark:text-[#81c995]" />
              ) : (
                <IconShare width={18} height={18} />
              )}
              <span className="hidden text-sm sm:inline">{shared ? '已复制' : '分享'}</span>
            </button>
            {themeToggle}
            <button
              data-testid="new-conversation"
              aria-label="新对话"
              className="flex items-center gap-1.5 rounded-full p-2 text-[#1a73e8] hover:bg-[#e8f0fe] sm:px-3 dark:text-[#8ab4f8] dark:hover:bg-[#2d2e30]"
              onClick={newConversation}
            >
              <IconPlus width={18} height={18} />
              <span className="hidden text-sm sm:inline">新对话</span>
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto py-4">
          {messages.length === 0 && (
            <div className="mt-14 text-center">
              <LMark size={44} />
              <p className="mt-4 text-sm text-[#5f6368] dark:text-[#9aa0a6]">
                问我任何云架构问题，比如「GKE 迁移到 Cloud Run 要注意什么？」
              </p>
            </div>
          )}
          <ul className="space-y-4">
            {messages.map((message, i) => (
              <li key={i} className={message.role === 'user' ? 'flex justify-end' : ''}>
                {message.role === 'user' ? (
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#e8f0fe] px-4 py-2.5 whitespace-pre-wrap dark:bg-[#394457]">
                    {message.content}
                    {message.attachments && message.attachments.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {message.attachments.map((a) => (
                          <a
                            key={a.fileId}
                            className="inline-flex items-center gap-1 rounded-lg bg-white/70 px-2 py-0.5 text-xs text-[#174ea6] dark:bg-black/30 dark:text-[#aecbfa]"
                            href={`/api/files?slug=${encodeURIComponent(slug)}&conversationId=${encodeURIComponent(conversationId)}&fileId=${encodeURIComponent(a.fileId)}`}
                          >
                            <IconPaperclip width={12} height={12} />
                            {a.name}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex max-w-full gap-2.5" data-testid="message-model">
                    <div className="min-w-0">
                      <Markdown content={message.content} />
                      {streaming && i === messages.length - 1 && (
                        <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-[#1a73e8] align-middle dark:bg-[#8ab4f8]" />
                      )}
                      {message.sources && message.sources.length > 0 && (
                        <div
                          className="mt-2 text-xs text-[#5f6368] dark:text-[#9aa0a6]"
                          data-testid="sources"
                        >
                          来源：
                          {message.sources.map((s, j) => (
                            <a
                              key={j}
                              href={s.uri}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="mr-2 text-[#1a73e8] underline dark:text-[#8ab4f8]"
                            >
                              {s.title}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div ref={bottomRef} />
        </div>

        {error && (
          <p
            className="mb-2 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
            data-testid="error-banner"
          >
            {error}
          </p>
        )}

        {pendingFiles.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {pendingFiles.map((f) => (
              <span
                key={f.fileId}
                data-testid="attachment-chip"
                className="flex items-center gap-1.5 rounded-full bg-[#e8f0fe] px-3 py-1 text-xs text-[#174ea6] dark:bg-[#394457] dark:text-[#aecbfa]"
              >
                <IconPaperclip width={12} height={12} />
                {f.name}
                <button
                  aria-label={`移除 ${f.name}`}
                  onClick={() => setPendingFiles((prev) => prev.filter((p) => p.fileId !== f.fileId))}
                >
                  <IconClose width={12} height={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="pb-2">
          <div className="flex items-end gap-1.5 rounded-3xl border border-[#dadce0] bg-[#f8f9fa] px-2 py-1.5 focus-within:border-[#1a73e8] sm:gap-2 dark:border-[#3c4043] dark:bg-[#1e1f20] dark:focus-within:border-[#8ab4f8]">
            <label
              className="cursor-pointer rounded-full p-2.5 text-[#5f6368] hover:bg-[#f1f3f4] dark:text-[#9aa0a6] dark:hover:bg-[#2d2e30]"
              aria-label="上传附件"
            >
              {uploading ? (
                <span className="inline-block h-5 w-5 animate-pulse text-center">…</span>
              ) : (
                <IconPaperclip />
              )}
              <input
                data-testid="upload-input"
                type="file"
                className="hidden"
                accept=".txt,.log,.md,.json,.yaml,.yml,.png,.jpg,.jpeg,.webp,.pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleUpload(file)
                  e.target.value = ''
                }}
              />
            </label>
            <textarea
              data-testid="chat-input"
              className="max-h-40 flex-1 resize-none bg-transparent px-1 py-2.5 outline-none placeholder:text-[#9aa0a6]"
              rows={1}
              placeholder="输入你的问题…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                // 中文/日文等输入法组合期间的 Enter 是"选词确认",不是发送
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void send()
                }
              }}
            />
            <button
              data-testid="send-btn"
              aria-label="发送"
              disabled={streaming || !input.trim()}
              onClick={() => void send()}
              className="rounded-full bg-[#1a73e8] p-2.5 text-white transition hover:bg-[#174ea6] disabled:opacity-40 dark:bg-[#8ab4f8] dark:text-[#131314] dark:hover:bg-[#aecbfa]"
            >
              <IconSend width={18} height={18} />
            </button>
          </div>
          <p className="pt-1.5 pb-1 text-center text-[11px] text-[#9aa0a6]">
            L 的建议仅供参考；生产环境变更请遵循贵司变更流程执行。
          </p>
        </div>
      </main>
    </div>
  )
}

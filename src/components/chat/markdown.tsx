'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { MermaidBlock } from './mermaid-block'

function toText(node: unknown): string {
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(toText).join('')
  return ''
}

/** 模型输出渲染：react-markdown 默认转义（无 raw HTML），mermaid 块单独接管。 */
export function Markdown({ content }: { content: string }) {
  return (
    <div className="chat-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code(props) {
            const { className, children } = props
            const language = /language-(\w+)/.exec(className ?? '')?.[1]
            if (language === 'mermaid') {
              return <MermaidBlock code={toText(children).trim()} />
            }
            return <code className={className}>{children}</code>
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}

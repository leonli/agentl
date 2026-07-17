'use client'

import { useEffect, useId, useState } from 'react'

/**
 * L 输出的 mermaid 代码块 → SVG（PRD C3a）。
 * securityLevel: 'strict'（mermaid 内建转义），渲染失败降级为代码块。
 * 流式期间 code 会以"半截"状态多次到达：
 *  - suppressErrorRendering: 禁止 mermaid 把错误图注入 document.body（否则页尾狂刷 Syntax error）
 *  - 防抖 150ms：跳过还在变化中的中间态，只渲染稳定快照
 *  - 失败态不粘滞：code 一变就重试，最终完整代码到达后正常出图
 * 本文件是全项目唯一的 dangerouslySetInnerHTML 豁免点（CODING-STANDARDS §2.5）：
 * 输入仅来自 mermaid.render 的产物，不直接插入模型原始输出。
 */
export function MermaidBlock({ code }: { code: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [svg, setSvg] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const mermaid = (await import('mermaid')).default
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: 'neutral',
            suppressErrorRendering: true,
          })
          // parse 先行校验（无 DOM 副作用），半截/坏语法在这里就地失败
          await mermaid.parse(code)
          const rendered = await mermaid.render(`m${id}`, code)
          if (!cancelled) {
            setSvg(rendered.svg)
            setFailed(false)
          }
        } catch {
          if (!cancelled) setFailed(true)
        }
      })()
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [code, id])

  if (svg && !failed) {
    return (
      <div
        data-testid="mermaid-rendered"
        className="my-2 overflow-x-auto rounded-lg border border-[#dadce0] bg-white p-3"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    )
  }
  if (failed) {
    return (
      <pre data-testid="mermaid-fallback">
        <code>{code}</code>
      </pre>
    )
  }
  return (
    <div className="my-2 rounded-lg border border-[#dadce0] bg-[#f8f9fa] p-4 text-sm text-[#5f6368]">
      图表渲染中…
    </div>
  )
}

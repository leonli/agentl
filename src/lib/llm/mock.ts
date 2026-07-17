import type { Usage } from '../metering/pricing'
import type { LlmClient, LlmEvent, LlmRequest } from './types'

const MERMAID_SNIPPET = [
  '',
  '```mermaid',
  'flowchart LR',
  '    A["Client"] --> B["Cloud Run"] --> C[("Firestore")]',
  '```',
  '',
].join('\n')

/** e2e 降级路径专用：语法非法的 mermaid，前端必须回退为代码块。 */
const BROKEN_MERMAID_SNIPPET = ['', '```mermaid', 'flowchart LR', '    A -->> !!syntax error!!', '```', ''].join(
  '\n',
)

/**
 * 测试/本地 mock（AGENTL_LLM=mock）：不联网、不烧钱、确定性输出。
 * e2e 依赖的行为：分块流式、含 mermaid 的回答、来源列表、usage 事件。
 */
export class MockLlmClient implements LlmClient {
  // eslint-disable-next-line @typescript-eslint/require-await
  async *stream(request: LlmRequest): AsyncGenerator<LlmEvent> {
    const lastUser = [...request.turns].reverse().find((t) => t.role === 'user')
    const question = lastUser?.text ?? ''

    const wantsBrokenDiagram = /坏图/.test(question)
    const wantsDiagram = /架构|diagram|mermaid|migrat|迁移/i.test(question)
    const offTopic = /写诗|笑话|八卦|闲聊/.test(question)

    // mermaid 块按行拆分流式输出——复现真实 Gemini 的"半截代码"中间态,
    // 前端必须撑得住(不往页面注入 Syntax error,最终正常出图/降级)
    const diagramChunks = (snippet: string) => snippet.split('\n').map((line) => `${line}\n`)

    const chunks = offTopic
      ? ['我只讨论技术与架构方案问题，', '欢迎聊聊你的云上需求。']
      : [
          `[mock] 关于「${question.slice(0, 40)}」：先给结论 —— 建议分三步走。`,
          '\n\n1. 评估现状与依赖；\n2. 小流量灰度验证；\n3. 全量切换并保留回滚窗口。',
          ...(wantsBrokenDiagram
            ? diagramChunks(BROKEN_MERMAID_SNIPPET)
            : wantsDiagram
              ? diagramChunks(MERMAID_SNIPPET)
              : ['\n\n如需更细的落地清单可以继续问我。']),
        ]

    for (const text of chunks) {
      yield { type: 'text', text }
    }

    if (request.enableSearch && !offTopic) {
      yield {
        type: 'sources',
        sources: [{ title: 'Google Cloud Docs (mock)', uri: 'https://cloud.google.com/docs' }],
      }
    }

    const inputChars = request.turns.reduce((sum, t) => sum + t.text.length, 0)
    const usage: Usage = {
      inputTokens: Math.max(1, Math.ceil(inputChars / 4)),
      outputTokens: offTopic ? 20 : 150,
      cachedInputTokens: 0,
      searchQueries: request.enableSearch && !offTopic ? 1 : 0,
    }
    yield { type: 'usage', usage }
  }
}

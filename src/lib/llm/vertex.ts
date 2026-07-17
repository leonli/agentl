import { GoogleGenAI, type Content, type Part } from '@google/genai'
import type { Usage } from '../metering/pricing'
import type { Source } from '../store/types'
import type { LlmClient, LlmEvent, LlmRequest } from './types'

/**
 * Vertex AI 实现（全球端点，ADC 免 Key）。
 * 工具面刻意只有 Google Search grounding —— v1 安全边界（架构文档 §4.2）。
 * 本文件不做单元测试（网络边界），由部署后 smoke 用例覆盖。
 */
export class VertexLlmClient implements LlmClient {
  private readonly ai: GoogleGenAI

  constructor(project: string, location: string) {
    this.ai = new GoogleGenAI({ vertexai: true, project, location })
  }

  async *stream(request: LlmRequest): AsyncGenerator<LlmEvent> {
    const contents: Content[] = request.turns.map((turn) => {
      const parts: Part[] = (turn.attachments ?? []).map((a) => ({
        fileData: { fileUri: a.gcsUri, mimeType: a.mime },
      }))
      parts.push({ text: turn.text })
      return { role: turn.role, parts }
    })

    const stream = await this.ai.models.generateContentStream({
      model: request.modelId,
      contents,
      config: {
        systemInstruction: request.systemPrompt,
        maxOutputTokens: request.maxOutputTokens,
        temperature: 0.4,
        ...(request.enableSearch ? { tools: [{ googleSearch: {} }] } : {}),
      },
    })

    let promptTokens = 0
    let outputTokens = 0
    let cachedTokens = 0
    let searchQueries = 0
    const sources = new Map<string, Source>()

    for await (const chunk of stream) {
      const text = chunk.text
      if (text) yield { type: 'text', text }

      const meta = chunk.usageMetadata
      if (meta) {
        promptTokens = meta.promptTokenCount ?? promptTokens
        outputTokens =
          (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0) || outputTokens
        cachedTokens = meta.cachedContentTokenCount ?? cachedTokens
      }

      const grounding = chunk.candidates?.[0]?.groundingMetadata
      if (grounding) {
        searchQueries = Math.max(searchQueries, grounding.webSearchQueries?.length ?? 0)
        for (const g of grounding.groundingChunks ?? []) {
          if (g.web?.uri) {
            sources.set(g.web.uri, { title: g.web.title ?? g.web.uri, uri: g.web.uri })
          }
        }
      }
    }

    if (sources.size > 0) yield { type: 'sources', sources: [...sources.values()] }

    const usage: Usage = {
      inputTokens: promptTokens,
      outputTokens,
      cachedInputTokens: cachedTokens,
      searchQueries,
    }
    yield { type: 'usage', usage }
  }
}

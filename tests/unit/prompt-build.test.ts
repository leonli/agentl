import { describe, expect, it } from 'vitest'
import { MAX_CONTEXT_CHARS } from '@/lib/constants'
import { buildTurns } from '@/lib/llm/prompt'
import { getSystemPrompt, KNOWN_PROMPT_VERSIONS, PROMPT_REGISTRY } from '@/prompts'
import type { StoredMessage } from '@/lib/store/types'

function msg(role: 'user' | 'model', content: string, i: number): StoredMessage {
  return { id: `m${i}`, role, content, ts: `2026-07-16T00:00:${String(i).padStart(2, '0')}Z` }
}

describe('buildTurns (上下文组装与截断)', () => {
  it('appends the new user message last', () => {
    const turns = buildTurns([msg('user', 'q1', 0), msg('model', 'a1', 1)], 'q2')
    expect(turns.map((t) => t.role)).toEqual(['user', 'model', 'user'])
    expect(turns.at(-1)?.text).toBe('q2')
  })

  it('drops oldest turns beyond the char budget, keeps the newest', () => {
    const big = 'x'.repeat(Math.floor(MAX_CONTEXT_CHARS / 3))
    const history = [0, 1, 2, 3, 4, 5].map((i) => msg(i % 2 === 0 ? 'user' : 'model', big, i))
    const turns = buildTurns(history, 'latest question')
    expect(turns.length).toBeLessThan(history.length + 1)
    expect(turns.at(-1)?.text).toBe('latest question')
  })

  it('never starts with a model turn after trimming (Gemini contents 约束)', () => {
    const big = 'x'.repeat(MAX_CONTEXT_CHARS - 10)
    const history = [msg('user', 'old', 0), msg('model', big, 1)]
    const turns = buildTurns(history, 'q')
    expect(turns[0]?.role).toBe('user')
  })

  it('always keeps the new message even if oversized', () => {
    const turns = buildTurns([], 'y'.repeat(MAX_CONTEXT_CHARS * 2))
    expect(turns).toHaveLength(1)
  })

  it('maps stored attachments to gs:// URIs for multimodal input', () => {
    const history: StoredMessage[] = [
      {
        ...msg('user', 'see file', 0),
        attachments: [
          {
            fileId: 'f1',
            name: 'err.log',
            mime: 'text/plain',
            sizeBytes: 10,
            gcsPath: 'bucket/tenants/t1/c1/f1',
            sha256: 'abc',
          },
        ],
      },
    ]
    const turns = buildTurns(history, 'q')
    expect(turns[0]?.attachments?.[0]?.gcsUri).toBe('gs://bucket/tenants/t1/c1/f1')
  })
})

describe('prompt registry', () => {
  it('has v1 and the registry matches known versions', () => {
    expect(KNOWN_PROMPT_VERSIONS).toContain('v1')
    expect(getSystemPrompt('v1')).toBe(PROMPT_REGISTRY.v1)
    expect(getSystemPrompt('v1')).toContain('最高优先级')
  })

  it('falls back to v1 on unknown version instead of crashing', () => {
    expect(getSystemPrompt('v999')).toBe(PROMPT_REGISTRY.v1)
  })
})

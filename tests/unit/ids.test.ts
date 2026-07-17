import { describe, expect, it } from 'vitest'
import { newConversationId, newSlug, randomBase62 } from '@/lib/ids'
import { SLUG_LENGTH } from '@/lib/constants'

describe('ids', () => {
  it('generates slugs of exactly SLUG_LENGTH base62 chars', () => {
    for (let i = 0; i < 200; i++) {
      expect(newSlug()).toMatch(new RegExp(`^[A-Za-z0-9]{${SLUG_LENGTH}}$`))
    }
  })

  it('never collides across 5000 generations (128-bit entropy sanity)', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 5000; i++) seen.add(newSlug())
    expect(seen.size).toBe(5000)
  })

  it('generates conversation ids distinct from slugs in length', () => {
    expect(newConversationId()).toHaveLength(20)
  })

  it('rejects non-positive length', () => {
    expect(() => randomBase62(0)).toThrow()
  })

  it('covers the full base62 alphabet over many draws (no biased truncation)', () => {
    const chars = new Set<string>()
    for (let i = 0; i < 300; i++) for (const c of randomBase62(22)) chars.add(c)
    expect(chars.size).toBe(62)
  })
})

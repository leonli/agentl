import { randomBytes } from 'node:crypto'
import { CONV_ID_LENGTH, FILE_ID_LENGTH, SLUG_LENGTH } from './constants'

const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** 拒绝采样生成无偏 base62 随机串（22 位 ≈ 130-bit 熵，不可枚举）。 */
export function randomBase62(length: number): string {
  if (length <= 0) throw new Error('length must be positive')
  const out: string[] = []
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      // 只接受 0..247，保证 62 整除区间内均匀
      if (byte < 248) {
        out.push(BASE62[byte % 62] as string)
        if (out.length === length) break
      }
    }
  }
  return out.join('')
}

export const newSlug = (): string => randomBase62(SLUG_LENGTH)
export const newConversationId = (): string => randomBase62(CONV_ID_LENGTH)
export const newFileId = (): string => randomBase62(FILE_ID_LENGTH)

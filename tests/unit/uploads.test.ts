import { describe, expect, it } from 'vitest'
import { UploadRejectedError } from '@/lib/errors'
import { validateUpload } from '@/lib/uploads/validate'

const LIMITS = { maxFileMb: 10 }
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const TEXT = new TextEncoder().encode('2026-07-16 ERROR conn refused 10.0.0.1\n')

describe('validateUpload (白名单 + 魔数双重校验, 架构 §4.5)', () => {
  it('accepts a real png and normalizes mime', () => {
    expect(validateUpload({ fileName: 'arch.png', sizeBytes: 100, head: PNG_MAGIC }, LIMITS)).toEqual(
      { extension: 'png', mime: 'image/png' },
    )
  })

  it('accepts utf-8 logs/json and maps them to text/plain (Gemini 输入类型)', () => {
    expect(validateUpload({ fileName: 'app.log', sizeBytes: 39, head: TEXT }, LIMITS).mime).toBe(
      'text/plain',
    )
    expect(validateUpload({ fileName: 'cfg.json', sizeBytes: 39, head: TEXT }, LIMITS).mime).toBe(
      'text/plain',
    )
  })

  it.each(['evil.html', 'x.svg', 'run.sh', 'a.exe', 'noext'])(
    'rejects non-allowlisted type: %s',
    (fileName) => {
      expect(() => validateUpload({ fileName, sizeBytes: 10, head: TEXT }, LIMITS)).toThrow(
        UploadRejectedError,
      )
    },
  )

  it('rejects a fake png (伪装扩展名被魔数拦截)', () => {
    expect(() => validateUpload({ fileName: 'fake.png', sizeBytes: 39, head: TEXT }, LIMITS)).toThrow(
      UploadRejectedError,
    )
  })

  it('rejects binary masquerading as .log (NUL 字节)', () => {
    const binary = new Uint8Array([0x4d, 0x5a, 0x00, 0x01])
    expect(() => validateUpload({ fileName: 'x.log', sizeBytes: 4, head: binary }, LIMITS)).toThrow(
      UploadRejectedError,
    )
  })

  it('rejects oversize and empty files', () => {
    expect(() =>
      validateUpload({ fileName: 'a.txt', sizeBytes: 11 * 1024 * 1024, head: TEXT }, LIMITS),
    ).toThrow(UploadRejectedError)
    expect(() =>
      validateUpload({ fileName: 'a.txt', sizeBytes: 0, head: new Uint8Array() }, LIMITS),
    ).toThrow(UploadRejectedError)
  })

  it('respects the per-tenant maxFileMb override (设置中心生效值)', () => {
    expect(() =>
      validateUpload({ fileName: 'a.txt', sizeBytes: 2 * 1024 * 1024, head: TEXT }, { maxFileMb: 1 }),
    ).toThrow(UploadRejectedError)
  })

  it('accepts a real pdf (%PDF magic)', () => {
    const pdf = new TextEncoder().encode('%PDF-1.7\n')
    expect(validateUpload({ fileName: 'doc.pdf', sizeBytes: 9, head: pdf }, LIMITS).mime).toBe(
      'application/pdf',
    )
  })

  it('rejects invalid UTF-8 text without NUL bytes (乱码不是文本)', () => {
    const invalidUtf8 = new Uint8Array([0xc3, 0x28, 0xa0, 0xa1])
    expect(() =>
      validateUpload({ fileName: 'x.txt', sizeBytes: 4, head: invalidUtf8 }, LIMITS),
    ).toThrow(UploadRejectedError)
  })

  it('rejects a head shorter than the magic bytes', () => {
    expect(() =>
      validateUpload({ fileName: 'p.png', sizeBytes: 2, head: new Uint8Array([0x89, 0x50]) }, LIMITS),
    ).toThrow(UploadRejectedError)
  })

  it('rejects RIFF container that is not WEBP (e.g. wav 伪装)', () => {
    const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45])
    expect(() => validateUpload({ fileName: 'i.webp', sizeBytes: 12, head: wav }, LIMITS)).toThrow(
      UploadRejectedError,
    )
  })

  it('accepts webp with RIFF....WEBP magic', () => {
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50])
    expect(validateUpload({ fileName: 'i.webp', sizeBytes: 12, head: webp }, LIMITS).mime).toBe(
      'image/webp',
    )
  })
})

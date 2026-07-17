import { UPLOAD_EXTENSION_ALLOWLIST } from '../constants'
import { UploadRejectedError } from '../errors'
import type { TenantLimits } from '../config/schema'

export interface ValidatedUpload {
  extension: string
  /** 归一化后的 MIME（送入 Gemini 与存储元数据用） */
  mime: string
}

/** 归一化 MIME：全部映射到 Gemini 支持的输入类型。 */
const MIME_BY_EXTENSION: Record<string, string> = {
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/plain',
  json: 'text/plain',
  yaml: 'text/plain',
  yml: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
}

/**
 * 上传双重校验（架构文档 §4.5）：扩展名白名单 + 魔数嗅探。
 * HTML/SVG/JS/可执行文件在白名单外直接被拒；伪装扩展名被魔数拦截。
 */
export function validateUpload(
  input: { fileName: string; sizeBytes: number; head: Uint8Array },
  limits: Pick<TenantLimits, 'maxFileMb'>,
): ValidatedUpload {
  const extension = (input.fileName.split('.').pop() ?? '').toLowerCase()
  if (!(UPLOAD_EXTENSION_ALLOWLIST as readonly string[]).includes(extension)) {
    throw new UploadRejectedError(
      `不支持的文件类型 .${extension || '(无扩展名)'}，仅支持: ${UPLOAD_EXTENSION_ALLOWLIST.join('/')}`,
    )
  }
  if (input.sizeBytes <= 0) throw new UploadRejectedError('文件为空')
  if (input.sizeBytes > limits.maxFileMb * 1024 * 1024) {
    throw new UploadRejectedError(`文件超过 ${limits.maxFileMb}MB 上限`)
  }
  if (!magicMatches(extension, input.head)) {
    throw new UploadRejectedError(
      '文件内容与扩展名不符，已拒绝',
      `magic mismatch for .${extension}`,
    )
  }
  return { extension, mime: MIME_BY_EXTENSION[extension] as string }
}

function magicMatches(extension: string, head: Uint8Array): boolean {
  switch (extension) {
    case 'png':
      return startsWith(head, [0x89, 0x50, 0x4e, 0x47])
    case 'jpg':
    case 'jpeg':
      return startsWith(head, [0xff, 0xd8, 0xff])
    case 'webp':
      return (
        startsWith(head, [0x52, 0x49, 0x46, 0x46]) && // RIFF
        head.length >= 12 &&
        head[8] === 0x57 && // W
        head[9] === 0x45 && // E
        head[10] === 0x42 && // B
        head[11] === 0x50 // P
      )
    case 'pdf':
      return startsWith(head, [0x25, 0x50, 0x44, 0x46]) // %PDF
    default:
      // 文本类：拒绝二进制（NUL 字节）与非法 UTF-8
      return isPlausibleText(head)
  }
}

function startsWith(head: Uint8Array, magic: number[]): boolean {
  if (head.length < magic.length) return false
  return magic.every((byte, i) => head[i] === byte)
}

function isPlausibleText(head: Uint8Array): boolean {
  if (head.length === 0) return false
  for (const byte of head) if (byte === 0) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head)
    return true
  } catch {
    return false
  }
}

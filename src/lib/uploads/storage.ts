import { Storage } from '@google-cloud/storage'
import { NotFoundError } from '../errors'

export interface StoredFile {
  buffer: Buffer
  mime: string
}

export interface UploadStorage {
  /** path 不含桶名（桶内路径 tenants/{tenantId}/{convId}/{fileId}.{ext}） */
  save(path: string, buffer: Buffer, mime: string): Promise<void>
  read(path: string): Promise<StoredFile>
  /** 删除某前缀下全部对象（admin 删会话时清附件）；前缀不存在时静默成功 */
  deletePrefix(prefix: string): Promise<void>
  /** 供 Vertex fileData 使用的完整 gcsPath（bucket/内部路径） */
  fullPath(path: string): string
}

/** 生产：GCS，桶不开公网，仅运行时 SA 可读写（架构 §4.5）。 */
export class GcsUploadStorage implements UploadStorage {
  private readonly bucket: ReturnType<Storage['bucket']>

  constructor(
    private readonly bucketName: string,
    storage: Storage = new Storage(),
  ) {
    this.bucket = storage.bucket(bucketName)
  }

  async save(path: string, buffer: Buffer, mime: string): Promise<void> {
    await this.bucket.file(path).save(buffer, { contentType: mime, resumable: false })
  }

  async read(path: string): Promise<StoredFile> {
    const file = this.bucket.file(path)
    const [exists] = await file.exists()
    if (!exists) throw new NotFoundError(`gcs ${path}`)
    const [meta] = await file.getMetadata()
    const [buffer] = await file.download()
    return { buffer, mime: meta.contentType ?? 'application/octet-stream' }
  }

  async deletePrefix(prefix: string): Promise<void> {
    await this.bucket.deleteFiles({ prefix })
  }

  fullPath(path: string): string {
    return `${this.bucketName}/${path}`
  }
}

/** 本地/e2e：内存文件桶（AGENTL_UPLOAD_BUCKET 为空时启用）。 */
export class MemoryUploadStorage implements UploadStorage {
  private files = new Map<string, StoredFile>()

  save(path: string, buffer: Buffer, mime: string): Promise<void> {
    this.files.set(path, { buffer, mime })
    return Promise.resolve()
  }

  read(path: string): Promise<StoredFile> {
    const file = this.files.get(path)
    if (!file) return Promise.reject(new NotFoundError(`memfile ${path}`))
    return Promise.resolve(file)
  }

  deletePrefix(prefix: string): Promise<void> {
    for (const key of this.files.keys()) {
      if (key.startsWith(prefix)) this.files.delete(key)
    }
    return Promise.resolve()
  }

  fullPath(path: string): string {
    return `memory-bucket/${path}`
  }
}

const globalCache = globalThis as unknown as { __agentlUploads?: UploadStorage }

export function getUploadStorage(bucketName: string): UploadStorage {
  globalCache.__agentlUploads ??= bucketName
    ? new GcsUploadStorage(bucketName)
    : new MemoryUploadStorage()
  return globalCache.__agentlUploads
}

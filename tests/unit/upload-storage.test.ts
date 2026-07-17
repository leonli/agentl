import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Storage } from '@google-cloud/storage'
import { NotFoundError } from '@/lib/errors'
import {
  GcsUploadStorage,
  MemoryUploadStorage,
  getUploadStorage,
} from '@/lib/uploads/storage'

/** 假 GCS 客户端：只实现 GcsUploadStorage 用到的 bucket().file() 面。 */
function makeFakeStorage(files: Map<string, { buffer: Buffer; contentType?: string }>) {
  const fake = {
    bucket: (_name: string) => ({
      file: (path: string) => ({
        save: (buffer: Buffer, opts: { contentType: string }) => {
          files.set(path, { buffer, contentType: opts.contentType })
          return Promise.resolve()
        },
        exists: () => Promise.resolve([files.has(path)]),
        getMetadata: () => Promise.resolve([{ contentType: files.get(path)?.contentType }]),
        download: () => Promise.resolve([files.get(path)?.buffer]),
      }),
      deleteFiles: ({ prefix }: { prefix: string }) => {
        for (const key of [...files.keys()]) {
          if (key.startsWith(prefix)) files.delete(key)
        }
        return Promise.resolve()
      },
    }),
  }
  return fake as unknown as Storage
}

describe('GcsUploadStorage (fake 客户端注入,不碰真 GCS)', () => {
  it('save 后能 read 回同样的内容与 mime', async () => {
    const files = new Map<string, { buffer: Buffer; contentType?: string }>()
    const storage = new GcsUploadStorage('test-bucket', makeFakeStorage(files))

    await storage.save('tenants/t1/c1/f1.png', Buffer.from('png-bytes'), 'image/png')
    const file = await storage.read('tenants/t1/c1/f1.png')
    expect(file.buffer.toString()).toBe('png-bytes')
    expect(file.mime).toBe('image/png')
  })

  it('read 不存在的路径抛 NotFoundError', async () => {
    const storage = new GcsUploadStorage('test-bucket', makeFakeStorage(new Map()))
    await expect(storage.read('tenants/t1/c1/nope.png')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('缺 contentType 时回退 application/octet-stream', async () => {
    const files = new Map([['p', { buffer: Buffer.from('x'), contentType: undefined }]])
    const storage = new GcsUploadStorage('test-bucket', makeFakeStorage(files))
    expect((await storage.read('p')).mime).toBe('application/octet-stream')
  })

  it('fullPath 拼出 Vertex fileData 需要的 bucket/path', () => {
    const storage = new GcsUploadStorage('test-bucket', makeFakeStorage(new Map()))
    expect(storage.fullPath('tenants/t1/c1/f1.pdf')).toBe('test-bucket/tenants/t1/c1/f1.pdf')
  })

  it('deletePrefix 只清该前缀下的对象(删会话清附件)', async () => {
    const files = new Map<string, { buffer: Buffer; contentType?: string }>()
    const storage = new GcsUploadStorage('test-bucket', makeFakeStorage(files))
    await storage.save('tenants/t1/c1/f1.png', Buffer.from('a'), 'image/png')
    await storage.save('tenants/t1/c2/f2.png', Buffer.from('b'), 'image/png')

    await storage.deletePrefix('tenants/t1/c1/')

    await expect(storage.read('tenants/t1/c1/f1.png')).rejects.toBeInstanceOf(NotFoundError)
    expect((await storage.read('tenants/t1/c2/f2.png')).buffer.toString()).toBe('b')
  })
})

describe('MemoryUploadStorage (本地/e2e 内存桶)', () => {
  it('save/read 往返一致', async () => {
    const storage = new MemoryUploadStorage()
    await storage.save('a/b.txt', Buffer.from('hello'), 'text/plain')
    const file = await storage.read('a/b.txt')
    expect(file.buffer.toString()).toBe('hello')
    expect(file.mime).toBe('text/plain')
  })

  it('read 不存在的路径抛 NotFoundError', async () => {
    await expect(new MemoryUploadStorage().read('nope')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('fullPath 有稳定前缀', () => {
    expect(new MemoryUploadStorage().fullPath('x')).toBe('memory-bucket/x')
  })

  it('deletePrefix 只清该前缀;前缀不存在时静默成功', async () => {
    const storage = new MemoryUploadStorage()
    await storage.save('t/c1/a.txt', Buffer.from('1'), 'text/plain')
    await storage.save('t/c2/b.txt', Buffer.from('2'), 'text/plain')

    await storage.deletePrefix('t/c1/')
    await storage.deletePrefix('t/none/')

    await expect(storage.read('t/c1/a.txt')).rejects.toBeInstanceOf(NotFoundError)
    expect((await storage.read('t/c2/b.txt')).buffer.toString()).toBe('2')
  })
})

describe('getUploadStorage (单例工厂)', () => {
  afterEach(() => {
    delete (globalThis as { __agentlUploads?: unknown }).__agentlUploads
    vi.restoreAllMocks()
  })

  it('桶名为空 → 内存桶,且重复调用返回同一实例', () => {
    const first = getUploadStorage('')
    expect(first).toBeInstanceOf(MemoryUploadStorage)
    expect(getUploadStorage('')).toBe(first)
  })

  it('给桶名 → GCS 适配器', () => {
    expect(getUploadStorage('some-bucket')).toBeInstanceOf(GcsUploadStorage)
  })
})

import { expect, test } from '@playwright/test'
import { ask, createTenant, enterChat } from './helpers'

test.describe('多租户隔离 (架构 §4.4)', () => {
  test('拿到 B 的 convId 也读不到 B 的对话 (IDOR)', async ({ request }) => {
    const tenantA = await createTenant(request, 'Iso-A e2e')
    const tenantB = await createTenant(request, 'Iso-B e2e')

    const created = await request.post('/api/conversations', {
      data: { slug: tenantB.slug, userName: 'SecretUserB' },
    })
    const { conversationId } = (await created.json()) as { conversationId: string }

    // 用 A 的 slug + B 的 convId 越权读取 → 404
    const stolen = await request.get(
      `/api/conversations?slug=${tenantA.slug}&id=${conversationId}`,
    )
    expect(stolen.status()).toBe(404)

    // 用 A 的 slug 往 B 的对话里发消息 → 404
    const inject = await request.post('/api/chat', {
      data: { slug: tenantA.slug, conversationId, message: 'hijack' },
    })
    expect(inject.status()).toBe(404)
  })
})

test.describe('文件上传 (架构 §4.5)', () => {
  test('上传日志 → 附件随消息发送 → 同对话可回看下载', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Upload e2e')
    await enterChat(page, tenant.slug)

    await page.getByTestId('upload-input').setInputFiles({
      name: 'error.log',
      mimeType: 'text/plain',
      buffer: Buffer.from('2026-07-16 ERROR upstream timeout at 10.0.0.8\n'),
    })
    await expect(page.getByTestId('attachment-chip')).toContainText('error.log')

    await ask(page, '帮我看看这个报错')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })
    // 附件链接可下载（应用代理,attachment 头）
    const link = page.getByRole('link', { name: /error\.log/ })
    await expect(link).toBeVisible()
    const href = await link.getAttribute('href')
    const download = await request.get(href!)
    expect(download.status()).toBe(200)
    expect(download.headers()['content-disposition']).toContain('attachment')
    expect(download.headers()['x-content-type-options']).toBe('nosniff')
  })

  test('HTML 文件被拒绝 (白名单)', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Upload-reject e2e')
    await enterChat(page, tenant.slug)
    await page.getByTestId('upload-input').setInputFiles({
      name: 'evil.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<script>alert(1)</script>'),
    })
    await expect(page.getByTestId('error-banner')).toContainText('不支持的文件类型')
  })

  test('伪装成 png 的文本被魔数拦截 (API 直连)', async ({ request }) => {
    const tenant = await createTenant(request, 'Upload-magic e2e')
    const conv = await request.post('/api/conversations', {
      data: { slug: tenant.slug, userName: 'Mallory' },
    })
    const { conversationId } = (await conv.json()) as { conversationId: string }
    const res = await request.post('/api/upload', {
      multipart: {
        slug: tenant.slug,
        conversationId,
        file: { name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('not a png') },
      },
    })
    expect(res.status()).toBe(400)
    expect(((await res.json()) as { message: string }).message).toContain('不符')
  })
})

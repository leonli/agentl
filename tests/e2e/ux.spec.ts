import { expect, test } from '@playwright/test'
import { ask, createTenant, enterChat } from './helpers'

test.describe('输入法与分享 (UX)', () => {
  test('中文输入法组合期间的 Enter 不发送;普通 Enter 正常发送', async ({ page, request }) => {
    const tenant = await createTenant(request, 'IME e2e')
    await enterChat(page, tenant.slug)

    const input = page.getByTestId('chat-input')
    await input.fill('拼音候选还没确认')
    // 模拟 IME 组合中的 Enter(isComposing=true):必须被忽略
    await input.evaluate((el) => {
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
          isComposing: true,
        }),
      )
    })
    await page.waitForTimeout(300)
    await expect(page.getByTestId('message-model')).toHaveCount(0)
    await expect(input).toHaveValue('拼音候选还没确认')

    // 组合结束后的普通 Enter:正常发送
    await input.press('Enter')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })
  })

  test('会话有专属子路径 URL,分享按钮可复制,直达链接能回看 (PRD C 端分享)', async ({
    page,
    request,
  }) => {
    const tenant = await createTenant(request, 'Share e2e')
    await enterChat(page, tenant.slug, 'Ken')
    await ask(page, '分享这段对话给同事')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })

    // URL 已切到 /c/{slug}/{convId}
    await expect(page).toHaveURL(new RegExp(`/c/${tenant.slug}/[A-Za-z0-9]{10,}$`))
    const shareUrl = page.url()

    await page.getByTestId('share-btn').click()
    await expect(page.getByTestId('share-btn')).toContainText('已复制')

    // 同事(全新无状态页面)打开分享链接 → 直接看到对话内容
    await page.context().clearCookies()
    const colleague = await page.context().newPage()
    await colleague.goto(shareUrl)
    await expect(colleague.getByText('分享这段对话给同事').first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(colleague.getByTestId('message-model').last()).toContainText('[mock]')
    await colleague.close()
  })

  test('不存在的 convId 分享链接 → 回落留名门并提示', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Share-404 e2e')
    await page.goto(`/c/${tenant.slug}/convDoesNotExist0000001`)
    await expect(page.getByTestId('error-banner')).toContainText('不存在')
    await expect(page.getByTestId('name-input')).toBeVisible()
  })
})

test.describe('同入口按昵称隔离 (PRD C2 细化)', () => {
  test('Ken 只看到 Ken 的会话,Mia 看不到 Ken 的', async ({ page, request }) => {
    const tenant = await createTenant(request, 'PerUser e2e')
    await enterChat(page, tenant.slug, 'Ken')
    await ask(page, 'Ken 的私密问题')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })

    await page.getByTestId('new-conversation').click()
    // Ken 名下列表包含自己的会话(标题=首问)
    await expect(page.getByTestId('conversation-item')).toContainText('Ken 的私密问题', {
      timeout: 10_000,
    })

    // 改名成 Mia → 列表刷新为空
    await page.getByTestId('name-input').fill('Mia')
    await page.waitForTimeout(600)
    await expect(page.getByTestId('conversation-item')).toHaveCount(0)
  })
})

test.describe('Admin: 会话按用户分组 + 删除 + 附件 (PRD A4 扩展)', () => {
  test('分组显示 → 附件可见可下载 → 会话可删除且附件同删', async ({ page, request }) => {
    const tenant = await createTenant(request, 'AdminConv e2e')

    // Ken 走 UI:带附件提问
    await enterChat(page, tenant.slug, 'Ken')
    await page.getByTestId('upload-input').setInputFiles({
      name: 'diag.log',
      mimeType: 'text/plain',
      buffer: Buffer.from('ERROR quota exceeded\n'),
    })
    await expect(page.getByTestId('attachment-chip')).toContainText('diag.log')
    await ask(page, 'Ken 的报错分析')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })

    // Mia 走 API:第二个用户的会话
    const conv = await request.post('/api/conversations', {
      data: { slug: tenant.slug, userName: 'Mia' },
    })
    const { conversationId: miaConv } = (await conv.json()) as { conversationId: string }
    const chat = await request.post('/api/chat', {
      data: { slug: tenant.slug, conversationId: miaConv, message: 'Mia 的问题' },
    })
    expect(chat.ok()).toBeTruthy()

    // 租户详情页:两个用户分组,各自名下只有自己的会话
    await page.goto(`/admin/tenants/${tenant.id}`)
    const groups = page.getByTestId('user-group')
    await expect(groups).toHaveCount(2)
    const kenGroup = groups.filter({ hasText: 'Ken' })
    await expect(kenGroup.getByText('Ken 的报错分析')).toBeVisible()
    await expect(kenGroup.getByText('Mia 的问题')).toHaveCount(0)

    // 打开 Ken 的会话:附件可见,且能通过 admin 代理下载
    await kenGroup.getByText('查看对话').click()
    const attachment = page.getByTestId('admin-attachment')
    await expect(attachment).toContainText('diag.log')
    const href = await attachment.getAttribute('href')
    const download = await request.get(href!)
    expect(download.status()).toBe(200)
    expect(download.headers()['content-disposition']).toContain('attachment')
    expect((await download.body()).toString()).toContain('quota exceeded')

    // 删除 Ken 的会话(确认框) → 分组消失,附件下载 404,审计留痕
    await page.goto(`/admin/tenants/${tenant.id}`)
    page.on('dialog', (dialog) => void dialog.accept())
    await groups.filter({ hasText: 'Ken' }).getByTestId('delete-conversation-btn').click()
    await expect(page.getByTestId('user-group')).toHaveCount(1, { timeout: 10_000 })
    await expect(page.getByTestId('user-group')).toContainText('Mia')
    expect((await request.get(href!)).status()).toBe(404)

    await page.goto('/admin/audit')
    await expect(page.getByText('conversation.delete').first()).toBeVisible()
  })
})

test.describe('响应式布局 (手机 390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  async function noHorizontalScroll(page: import('@playwright/test').Page) {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
  }

  test('admin 手机可用:导航可点,页面不横向溢出', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Mobile-admin e2e')
    await page.goto('/admin')
    await expect(page.getByTestId('admin-nav')).toBeVisible()
    await noHorizontalScroll(page)

    await page.getByTestId('admin-nav').getByText('客户入口').click()
    await expect(page.getByText('Mobile-admin e2e')).toBeVisible()
    await noHorizontalScroll(page)

    await page.goto(`/admin/tenants/${tenant.id}`)
    await noHorizontalScroll(page)

    await page.goto('/admin/settings')
    await noHorizontalScroll(page)
  })

  test('C 端手机可用:完整问答流程不横向溢出', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Mobile-c e2e')
    await enterChat(page, tenant.slug, 'Ken')
    await noHorizontalScroll(page)
    await ask(page, '手机上问架构问题')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })
    await noHorizontalScroll(page)
  })
})

test.describe('黑白皮肤 (C 端)', () => {
  test('主题可切换且刷新后保持', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Theme e2e')
    await enterChat(page, tenant.slug, 'Ken')

    // 默认浅色(Playwright colorScheme 默认 light)
    await expect(page.locator('div.dark')).toHaveCount(0)

    await page.getByTestId('theme-toggle').click()
    await expect(page.locator('div.dark')).toHaveCount(1)

    // 刷新后(URL 已是 /c/{slug}/{convId})主题依旧是深色
    await page.reload()
    await expect(page.getByTestId('chat-input')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('div.dark')).toHaveCount(1)
  })
})

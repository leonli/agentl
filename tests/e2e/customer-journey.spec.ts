import { expect, test } from '@playwright/test'
import { ask, createTenant, enterChat } from './helpers'

test.describe('客户完整旅程 (PRD 场景①)', () => {
  test('开入口 → 留名 → 提问 → 流式回答 + mermaid 渲染 + 来源', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Acme Robotics e2e')

    await enterChat(page, tenant.slug, 'Ken')
    await ask(page, '我们要把 GKE 迁移到 Cloud Run，给个架构建议')

    const reply = page.getByTestId('message-model').last()
    await expect(reply).toContainText('[mock]', { timeout: 15_000 })
    // C3a: mermaid 必须渲染成 SVG
    await expect(page.getByTestId('mermaid-rendered')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('mermaid-rendered').locator('svg')).toBeVisible()
    // 流式期间的半截 mermaid 不得往页面注入 mermaid 错误图(bug 回归:页尾狂刷 Syntax error)
    await expect(page.locator('body')).not.toContainText('Syntax error in text')
    // C4: 搜索来源展示
    await expect(page.getByTestId('sources')).toBeVisible()
  })

  test('C3a 降级路径: 坏 mermaid 回退为代码块', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Fallback e2e')
    await enterChat(page, tenant.slug)
    await ask(page, '给我一个坏图')
    await expect(page.getByTestId('mermaid-fallback')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('mermaid-rendered')).toHaveCount(0)
    // 坏图降级也不得注入 mermaid 错误图到页面
    await expect(page.locator('body')).not.toContainText('Syntax error in text')
  })

  test('新对话重新留名(名字预填) + 历史对话可回看', async ({ page, request }) => {
    const tenant = await createTenant(request, 'History e2e')
    await enterChat(page, tenant.slug, 'Mia')
    await ask(page, '第一问：VPC 怎么规划')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })

    await page.getByTestId('new-conversation').click()
    // 名字预填（PRD C2：每个新对话都留名,但不折腾用户重打）
    await expect(page.getByTestId('name-input')).toHaveValue('Mia')
    // 旧对话在列表里，点开能看到历史
    await page.getByText('第一问：VPC 怎么规划').click()
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]')
  })

  test('admin 能看到客户对话原文 (PRD A4)', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Visibility e2e')
    await enterChat(page, tenant.slug, 'Zoe')
    await ask(page, 'BigQuery 成本优化怎么做')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })

    await page.goto(`/admin/tenants/${tenant.id}`)
    await expect(page.getByText('Zoe')).toBeVisible()
    await page.getByText('查看对话').first().click()
    await expect(page.getByText('BigQuery 成本优化怎么做').first()).toBeVisible()
    await expect(page.getByText('[mock]', { exact: false }).first()).toBeVisible()
  })
})

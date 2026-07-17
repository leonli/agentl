import { expect, test } from '@playwright/test'
import { ask, createTenant, enterChat, patchTenant, putConfig } from './helpers'

test.describe('护栏与限流 (架构 §4.3)', () => {
  test('改租户 RPM 后立即生效: 第二问被限流 (设置即时生效 e2e)', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Ratelimit e2e')

    // 通过 UI 把该租户 RPM 调成 1（PRD A2 + 参数即时生效）
    await page.goto(`/admin/tenants/${tenant.id}`)
    await page.getByTestId('limit-rpm').fill('1')
    await page.getByTestId('save-limits-btn').click()
    await expect(page.getByText('已保存')).toBeVisible()

    await enterChat(page, tenant.slug)
    await ask(page, '第一问')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })
    await ask(page, '第二问（应被限流）')
    await expect(page.getByTestId('error-banner')).toContainText('太快', { timeout: 10_000 })
  })

  test('回收入口: 旧 URL 立即 404 (PRD A1)', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Revoke e2e')
    await page.goto(`/c/${tenant.slug}`)
    await expect(page.getByTestId('name-input')).toBeVisible()

    await patchTenant(request, tenant.id, { status: 'revoked' })
    const response = await page.goto(`/c/${tenant.slug}`)
    expect(response?.status()).toBe(404)

    // Admin 客户入口列表用彩色状态标签区分,管理员一眼可辨(PRD A1)
    await page.goto('/admin/tenants')
    const revokedRow = page.locator('li', { hasText: 'Revoke e2e' })
    await expect(revokedRow.getByTestId('status-badge')).toContainText('已回收')
    await expect(revokedRow.getByTestId('status-badge')).toHaveAttribute('data-status', 'revoked')
  })

  test('暂停入口: 显示友好提示而非 404', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Suspend e2e')

    await page.goto(`/admin/tenants/${tenant.id}`)
    await expect(page.getByTestId('status-badge')).toContainText('活跃')

    await patchTenant(request, tenant.id, { status: 'suspended' })
    await page.goto(`/c/${tenant.slug}`)
    await expect(page.getByTestId('entry-blocked')).toContainText('暂停')

    await page.goto(`/admin/tenants/${tenant.id}`)
    await expect(page.getByTestId('status-badge')).toContainText('已暂停')
    await expect(page.getByTestId('status-badge')).toHaveAttribute('data-status', 'suspended')
  })

  test('全局日预算耗尽: 拒绝并给友好文案 (第1层熔断)', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Budget e2e')
    await putConfig(request, { globalDailyBudgetUsd: 0.01 })
    try {
      await enterChat(page, tenant.slug)
      await ask(page, '这个请求应该被预算熔断')
      await expect(page.getByTestId('error-banner')).toContainText('额度已用完', {
        timeout: 10_000,
      })
    } finally {
      await putConfig(request, { globalDailyBudgetUsd: 50 }) // 恢复,不影响后续用例
    }
  })

  test('无关话题被 L 一句话拦截 (C10 省钱护栏)', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Offtopic e2e')
    await enterChat(page, tenant.slug)
    await ask(page, '给我写诗一首')
    const reply = page.getByTestId('message-model').last()
    await expect(reply).toContainText('只讨论技术', { timeout: 15_000 })
  })
})

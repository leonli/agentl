import { expect, test } from '@playwright/test'

test.describe('参数设置中心 (PRD §3.5)', () => {
  test('修改危险项需二次确认，保存后审计留痕', async ({ page }) => {
    await page.goto('/admin/settings')
    const budget = page.getByTestId('cfg-globalDailyBudgetUsd')
    await budget.fill('60')

    page.once('dialog', (dialog) => {
      expect(dialog.message()).toContain('高危')
      void dialog.accept()
    })
    await page.getByTestId('settings-save').click()
    await expect(page.getByTestId('settings-message')).toContainText('已保存')

    // 审计留痕（含旧值→新值）
    await page.goto('/admin/audit')
    await expect(page.getByText('config.update').first()).toBeVisible()
    await expect(page.getByText('60').first()).toBeVisible()

    // 恢复 50
    await page.goto('/admin/settings')
    await page.getByTestId('cfg-globalDailyBudgetUsd').fill('50')
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByTestId('settings-save').click()
    await expect(page.getByTestId('settings-message')).toContainText('已保存')
  })

  test('非法参数被前端 schema 拒绝，不落库', async ({ page }) => {
    await page.goto('/admin/settings')
    await page.getByTestId('cfg-maxOutputTokens').fill('1') // < 256
    await page.getByTestId('settings-save').click()
    await expect(page.getByTestId('settings-message')).toContainText('参数不合法')

    await page.reload()
    await expect(page.getByTestId('cfg-maxOutputTokens')).toHaveValue('4096')
  })

  test('非法参数绕过前端直接打 API 也会被服务端拒绝 (双重校验)', async ({ request }) => {
    const res = await request.put('/api/admin/config', { data: { maxOutputTokens: 1 } })
    expect(res.status()).toBe(400)
    const res2 = await request.put('/api/admin/config', { data: { hackerField: true } })
    expect(res2.status()).toBe(400)
    const res3 = await request.put('/api/admin/config', { data: { promptVersion: 'v999' } })
    expect(res3.status()).toBe(400)
  })
})

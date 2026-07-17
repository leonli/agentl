import { expect, test } from '@playwright/test'
import { ask, createTenant, enterChat } from './helpers'

test.describe('每日报告 (PRD §3.4 / A5)', () => {
  test('对话后生成当日报告，Admin 报告页可读', async ({ page, request }) => {
    const tenant = await createTenant(request, 'Report e2e')
    await enterChat(page, tenant.slug, 'Ken')
    await ask(page, 'Spanner 和 Cloud SQL 怎么选')
    await expect(page.getByTestId('message-model').last()).toContainText('[mock]', {
      timeout: 15_000,
    })

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(
      new Date(),
    )
    const res = await request.post('/api/admin/reports/generate', { data: { date: today } })
    expect(res.ok()).toBeTruthy()

    await page.goto(`/admin/reports?date=${today}`)
    await expect(page.getByText('速览')).toBeVisible()
    await expect(page.getByText(`L 每日报告 · ${today}`)).toBeVisible()
  })
})

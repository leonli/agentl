import { expect, type APIRequestContext, type Page } from '@playwright/test'

export interface TenantInfo {
  id: string
  slug: string
  name: string
}

/** 测试装配走 admin API（open 模式）；UI 覆盖由 journey 用例负责。 */
export async function createTenant(request: APIRequestContext, name: string): Promise<TenantInfo> {
  const res = await request.post('/api/admin/tenants', { data: { name } })
  expect(res.status()).toBe(201)
  const { tenant } = (await res.json()) as { tenant: TenantInfo }
  return tenant
}

export async function patchTenant(
  request: APIRequestContext,
  id: string,
  patch: unknown,
): Promise<void> {
  const res = await request.patch(`/api/admin/tenants/${id}`, { data: patch })
  expect(res.ok()).toBeTruthy()
}

export async function putConfig(request: APIRequestContext, patch: unknown): Promise<void> {
  const res = await request.put('/api/admin/config', { data: patch })
  expect(res.ok()).toBeTruthy()
}

/** 走完留名门，进入聊天界面。 */
export async function enterChat(page: Page, slug: string, userName = 'Ken'): Promise<void> {
  await page.goto(`/c/${slug}`)
  await page.getByTestId('name-input').fill(userName)
  await page.getByTestId('start-btn').click()
  await expect(page.getByTestId('chat-input')).toBeVisible()
}

export async function ask(page: Page, question: string): Promise<void> {
  await page.getByTestId('chat-input').fill(question)
  await page.getByTestId('send-btn').click()
}

import { describe, expect, it } from 'vitest'
import { NotFoundError, TenantSuspendedError } from '@/lib/errors'
import { requireTenantById, resolveTenantBySlug } from '@/lib/tenancy/resolve'
import { makeHarness, makeTenant } from './helpers'

describe('resolveTenantBySlug (slug 是唯一入口)', () => {
  it('resolves an active tenant', async () => {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h)
    await expect(resolveTenantBySlug(h.store.tenants, slug)).resolves.toMatchObject({
      id: tenant.id,
    })
  })

  it('404s unknown and malformed slugs identically (不给枚举者信息)', async () => {
    const h = await makeHarness()
    await expect(resolveTenantBySlug(h.store.tenants, 'a'.repeat(22))).rejects.toBeInstanceOf(
      NotFoundError,
    )
    await expect(resolveTenantBySlug(h.store.tenants, '../etc/passwd')).rejects.toBeInstanceOf(
      NotFoundError,
    )
    await expect(resolveTenantBySlug(h.store.tenants, '')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('404s a revoked tenant (回收即失效)', async () => {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h)
    await h.store.tenants.update(tenant.id, { status: 'revoked' })
    await expect(resolveTenantBySlug(h.store.tenants, slug)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('403s a suspended tenant with友好提示', async () => {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h)
    await h.store.tenants.update(tenant.id, { status: 'suspended' })
    await expect(resolveTenantBySlug(h.store.tenants, slug)).rejects.toBeInstanceOf(
      TenantSuspendedError,
    )
  })

  it('rotated slug: old dies, new works (轮换保留数据)', async () => {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h)
    await h.store.tenants.rotateSlug(tenant.id, 'B'.repeat(22))
    await expect(resolveTenantBySlug(h.store.tenants, slug)).rejects.toBeInstanceOf(NotFoundError)
    await expect(resolveTenantBySlug(h.store.tenants, 'B'.repeat(22))).resolves.toMatchObject({
      id: tenant.id,
    })
  })
})

describe('cross-tenant isolation (IDOR, 架构 §4.4)', () => {
  it('tenant A cannot read tenant B conversation/messages even with the right convId', async () => {
    const h = await makeHarness()
    const { tenant: tenantA } = await makeTenant(h, 'A')
    const { tenant: tenantB } = await makeTenant(h, 'B')
    await h.store.conversations.create(tenantB.id, {
      id: 'convB0000000000000000',
      userName: 'Ken',
      at: '2026-07-16T00:00:00Z',
    })
    await h.store.messages.append(tenantB.id, 'convB0000000000000000', {
      id: 'm1',
      role: 'user',
      content: 'secret of B',
      ts: '2026-07-16T00:00:01Z',
    })

    expect(await h.store.conversations.get(tenantA.id, 'convB0000000000000000')).toBeNull()
    await expect(h.store.messages.list(tenantA.id, 'convB0000000000000000')).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})

describe('requireTenantById (admin 按 id 取租户)', () => {
  it('returns the tenant for a valid id (任意状态都可查,admin 合法跨租户)', async () => {
    const h = await makeHarness()
    const { tenant } = await makeTenant(h)
    await h.store.tenants.update(tenant.id, { status: 'revoked' })
    await expect(requireTenantById(h.store.tenants, tenant.id)).resolves.toMatchObject({
      id: tenant.id,
      status: 'revoked',
    })
  })

  it('404s malformed ids before touching the store (路径注入防线)', async () => {
    const h = await makeHarness()
    await expect(requireTenantById(h.store.tenants, '../etc/passwd')).rejects.toBeInstanceOf(
      NotFoundError,
    )
    await expect(requireTenantById(h.store.tenants, '')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('404s an unknown id', async () => {
    const h = await makeHarness()
    await expect(requireTenantById(h.store.tenants, 'doesNotExist123')).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})

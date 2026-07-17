import { NotFoundError, TenantSuspendedError } from '../errors'
import { unsafeAsTenantId } from './tenant-id'
import type { Tenant, TenantStore } from '../store/types'

/**
 * slug → 租户 的唯一入口。业务代码只能从这里获得 Tenant（连带 TenantId）。
 * revoked/未知 slug 统一 404（不区分"不存在"与"已回收"，不给枚举者信息）。
 */
export async function resolveTenantBySlug(tenants: TenantStore, slug: string): Promise<Tenant> {
  if (!/^[A-Za-z0-9]{10,64}$/.test(slug)) throw new NotFoundError('malformed slug')
  const tenant = await tenants.getBySlug(slug)
  if (!tenant || tenant.status === 'revoked') throw new NotFoundError(`slug ${slug.slice(0, 6)}…`)
  if (tenant.status === 'suspended') throw new TenantSuspendedError()
  return tenant
}

/** Admin 专用：按 id 取租户（admin 合法地跨租户操作；仍校验存在性）。 */
export async function requireTenantById(tenants: TenantStore, rawId: string): Promise<Tenant> {
  if (!/^[A-Za-z0-9]{1,64}$/.test(rawId)) throw new NotFoundError('malformed tenant id')
  const tenant = await tenants.getById(unsafeAsTenantId(rawId))
  if (!tenant) throw new NotFoundError(`tenant ${rawId}`)
  return tenant
}

/**
 * 租户隔离的类型层强制（CODING-STANDARDS §2.2）：
 * TenantId 是 branded type，裸 string 传不进 DAO；
 * 唯一的合法产地是本模块（slug 解析）与 store 层内部。
 */

declare const tenantIdBrand: unique symbol
export type TenantId = string & { readonly [tenantIdBrand]: 'TenantId' }

/** 仅限 tenancy/store 内部使用；业务代码永远从 resolveTenant 获得 TenantId。 */
export function unsafeAsTenantId(raw: string): TenantId {
  if (!raw) throw new Error('empty tenant id')
  return raw as TenantId
}

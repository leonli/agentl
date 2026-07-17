import Link from 'next/link'
import { getServices } from '@/lib/services'
import { StatusBadge } from '@/components/admin/status-badge'
import { TenantCreateForm } from '@/components/admin/tenant-create-form'

export const dynamic = 'force-dynamic'

export default async function TenantsPage() {
  const services = await getServices()
  const tenants = await services.store.tenants.list()
  return (
    <div>
      <h2 className="text-xl font-bold">客户入口</h2>
      <TenantCreateForm />
      <ul className="mt-6 space-y-2">
        {tenants.map((tenant) => (
          <li key={tenant.id}>
            <Link
              href={`/admin/tenants/${tenant.id}`}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#dadce0] px-4 py-3 hover:border-[#1a73e8]"
            >
              <span className="flex items-center gap-3">
                <span className="font-medium">{tenant.name}</span>
                <StatusBadge status={tenant.status} />
              </span>
              <span className="text-xs text-[#5f6368]">建于 {tenant.createdAt.slice(0, 10)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

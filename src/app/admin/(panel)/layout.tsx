import { signOut } from '@/app/admin/actions'
import { AdminShell } from '@/components/admin/kit/AdminShell'
import '@/components/admin/kit/admin-kit.css'
import '@/components/admin/kit/admin-brand.css'
import { requireAdmin } from '@/lib/auth/admin'

export const dynamic = 'force-dynamic'

/** The frame, menus, search and dialogs are the shared admin design (components/admin/kit). */
export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin()
  return (
    <AdminShell email={admin.email} signOut={signOut}>
      {children}
    </AdminShell>
  )
}

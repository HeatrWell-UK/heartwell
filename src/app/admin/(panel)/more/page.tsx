import type { Metadata } from 'next'
import { signOut } from '@/app/admin/actions'
import { MorePage } from '@/components/admin/kit/MorePage'
import { leadCounts } from '@/lib/admin/load-leads'
import { orderOverview } from '@/lib/admin/load-orders'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'More' }
export const dynamic = 'force-dynamic'

/** On phones, every section that isn't on the tab bar, in the same groups as the desktop sidebar (src/lib/admin/nav.ts). */
export default async function AdminMorePage() {
  const db = await createClient()
  const [reviews, videos, overview, leads] = await Promise.all([
    db.from('reviews').select('id', { count: 'exact', head: true }).eq('is_approved', false),
    db.from('videos').select('id', { count: 'exact', head: true }).eq('is_active', true),
    orderOverview(),
    leadCounts(),
  ])
  const waiting = reviews.count ?? 0
  return (
    <MorePage
      signOut={signOut}
      shopHref="/"
      notes={{
        '/admin/workstation': overview.toVerify ? { text: `${overview.toVerify} to verify, ${overview.counts.pending_cod ?? 0} waiting to confirm`, waiting: true } : { text: 'Every open job, grouped and filterable' },
        '/admin/reviews': waiting ? { text: `${waiting} waiting`, waiting: true } : { text: 'Nothing waiting' },
        '/admin/videos': { text: `${videos.count ?? 0} on the site` },
        ...(leads.messages ? { '/admin/leads': { text: `${leads.messages} messages`, waiting: true } } : {}),
      }}
    />
  )
}

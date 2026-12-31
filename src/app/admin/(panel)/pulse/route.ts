// The numbers beside the admin's menu: what is waiting on each page, and the
// newest order. The shell reads it every minute and a half, so the open-job
// count (the same one the Workstation shows) is worked out at most every 20
// seconds however many tabs are open. Admins only; no phone, email or address.
import { NextResponse } from 'next/server'
import { getAdmin } from '@/lib/auth/admin'
import { loadWorkstation } from '@/lib/admin/load-workstation'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

let jobs: { at: number; open: number | null; review: number } | null = null

async function openJobs() {
  if (jobs && Date.now() - jobs.at < 20_000) return jobs
  try {
    const open = (await loadWorkstation()).items.filter((i) => i.group !== 'done')
    jobs = { at: Date.now(), open: open.length, review: open.filter((i) => i.kind === 'source_review').length }
  } catch {
    jobs = { at: Date.now(), open: null, review: 0 }
  }
  return jobs
}

export async function GET() {
  if (!(await getAdmin())) return new NextResponse(null, { status: 403 })
  const db = await createClient()
  const head = { count: 'exact' as const, head: true }
  const [waiting, samples, messages, baskets, reviews, latest, open] = await Promise.all([
    db.from('orders').select('id', head).eq('is_test', false).eq('status', 'pending_cod').is('held_at', null),
    db.from('sample_requests').select('id', head).eq('status', 'pending').eq('is_test', false),
    db.from('contact_messages').select('id', head).eq('status', 'new').eq('is_test', false),
    db.from('basket_reminder_leads').select('id', head).eq('status', 'active').eq('is_test', false),
    db.from('reviews').select('id', head).eq('is_approved', false),
    db.from('orders').select('id, reference, customer_name').eq('is_test', false).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    openJobs(),
  ])
  return NextResponse.json(
    {
      counts: {
        '/admin/orders': waiting.count ?? 0,
        '/admin/leads': (samples.count ?? 0) + (messages.count ?? 0) + (baskets.count ?? 0),
        '/admin/reviews': reviews.count ?? 0,
        '/admin/workstation': open.open ?? 0,
        '/admin/source-review': open.review,
      },
      todo: open.open,
      latest: latest.data ? { id: latest.data.id, code: latest.data.reference ?? latest.data.id.slice(0, 8), name: latest.data.customer_name.trim().split(/\s+/)[0] ?? 'a customer' } : null,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}

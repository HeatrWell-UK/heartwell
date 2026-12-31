import type { Metadata } from 'next'
import Link from 'next/link'
import { HealthPanel, LatestOrders, TaskList, WaitingList } from '@/components/admin/kit/HomePieces'
import { Icon } from '@/components/admin/kit/icons'
import { loadStatus } from '@/lib/admin/load-status'
import { overallLevel } from '@/lib/admin/status'
import { listOrders, orderOverview } from '@/lib/admin/load-orders'
import { leadCounts } from '@/lib/admin/load-leads'
import { createClient } from '@/lib/supabase/server'
import { homeTasks } from '@/lib/admin/home-tasks'
import { loadWorkstation } from '@/lib/admin/load-workstation'
import { dualTime, isStatus, STATUS_LABEL } from '@/lib/admin/orders'
import { formatPrice } from '@/lib/format'
import { Metric, Metrics, PageHeader, Panel } from '@/components/admin/AdminUi'
import { deadlineText, SIGNAL_LABEL, summary, verificationDueByOrder, type ClassifiedRow } from '@/lib/admin/conversions'

export const metadata: Metadata = { title: 'Home' }
export const dynamic = 'force-dynamic'

export default async function AdminHomePage() {
  const [{ data, checks }, overview, recent, leads, reviews, conv, work] = await Promise.all([
    loadStatus(),
    orderOverview(),
    listOrders({ filter: 'all', q: '', page: 1 }),
    leadCounts(),
    createClient().then((db) => db.from('reviews').select('id', { count: 'exact', head: true }).eq('is_approved', false)),
    // Run 25: what the conversion console says needs a person, so it's seen on the first screen.
    createClient().then((db) => db.rpc('admin_conversion_overview')),
    loadWorkstation(),
  ])
  const convData = (conv.data ?? null) as unknown as { at: string; rows: ClassifiedRow[] } | null
  const convNow = convData?.at ? new Date(convData.at) : new Date()
  const due = verificationDueByOrder(convData?.rows ?? [], convNow)
  const sig = summary(convData?.rows ?? [])
  const readyEvents = sig.metaPurchaseReady + sig.metaDeliveryReady + sig.ga4Ready
  const waiting = [
    { label: leads.samples === 1 ? 'sample to post' : 'samples to post', count: leads.samples, href: '/admin/leads?tab=samples' },
    { label: leads.messages === 1 ? 'message' : 'messages', count: leads.messages, href: '/admin/leads?tab=messages' },
    { label: reviews.count === 1 ? 'review to check' : 'reviews to check', count: reviews.count ?? 0, href: '/admin/reviews' },
    { label: leads.baskets === 1 ? 'basket reminder' : 'basket reminders', count: leads.baskets, href: '/admin/leads?tab=baskets' },
  ].filter((w) => w.count > 0)
  const overall = overallLevel(checks)
  // What needs fixing, problems first, in the Status page's words.
  const problems = checks.filter((c) => c.level !== 'ok').sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'))
  const placed = (at: string) => {
    const d = dualTime(at)
    return d ? `${d.uk} UK · ${d.pk} PK` : null
  }

  return (
    <div className="adm-stack">
      <PageHeader
        title="Home"
        intro="What needs doing, in order, and where to do it. Figures count real orders only."
        actions={
          <>
            <Link href="/admin/catalogue/new" className="adm-btn">
              Add a product
            </Link>
            <Link href="/admin/orders/new" className="adm-btn adm-only-phone" data-kind="primary">
              <Icon name="plus" size={17} /> WhatsApp or phone order
            </Link>
          </>
        }
      />

      <Metrics label="The shop at a glance">
        <Metric label="Needs attention" value={overview.attention} note={overview.held ? `Waiting or confirmed, ${overview.held} on hold` : 'Waiting or confirmed orders'} tone={overview.attention ? 'action' : 'plain'} href="/admin/orders?filter=attention" />
        <Metric label="To verify" value={overview.toVerify} note="Confirmed, not checked by staff" tone={overview.toVerify ? 'action' : 'plain'} href="/admin/orders?filter=verify" />
        <Metric label="To collect" value={formatPrice(overview.openValue)} note={`Open orders, after ${formatPrice(overview.openDeposits)} in deposits`} href="/admin/orders?filter=attention" />
        <Metric label="Signals ready" value={readyEvents} note={`${data?.catalogue.active_products ?? 0} products on sale`} tone={readyEvents ? 'ready' : 'plain'} href="/admin/meta?state=ready" />
      </Metrics>

      {due.length > 0 && (
        <Panel title="Verify before the deadline" tone="action" id="home-verify" flush>
          <ul className="adm-rows">
            {due.map((o) => (
              <li key={o.order_id}>
                <Link href={`/admin/orders/${o.order_id}#next-step`} className="adm-row">
                  <b className="font-mono text-sm">{o.reference}</b>
                  <span className="tabular-nums">{formatPrice(o.total)}</span>
                  <small>{o.deadlines.map((d) => `${SIGNAL_LABEL[d.signal]} by ${deadlineText(d.expires_at, convNow)}`).join(' · ')}</small>
                </Link>
              </li>
            ))}
          </ul>
          <p className="m-0 border-t border-zinc-200 px-5 py-3 text-sm text-zinc-600">Only after speaking to the customer. Open the order and press Verify.</p>
        </Panel>
      )}

      <div className="adm-split">
        <div className="adm-stack">
          <TaskList tasks={homeTasks(work.items)} />
          <LatestOrders
            allHref="/admin/orders?filter=all"
            orders={recent.orders.slice(0, 5).map((o) => ({ id: o.id, code: o.reference ?? o.id.slice(0, 8), status: o.status, statusLabel: isStatus(o.status) ? STATUS_LABEL[o.status] : o.status, test: o.is_test, customer: o.customer_name, total: formatPrice(o.total_amount), placed: placed(o.created_at) }))}
          />
        </div>
        <div className="adm-stack">
          <WaitingList items={waiting.map((w) => ({ key: w.href, label: `${w.count} ${w.label}`, href: w.href }))} />
          <HealthPanel
            headline={problems.length === 0 ? 'Everything is working.' : overall === 'error' ? 'Something needs attention.' : 'Working, with some parts not set up yet.'}
            state={overall === 'ok' ? 'good' : overall === 'error' ? 'bad' : 'action'}
            items={problems.map((c) => ({ key: c.key, title: c.title, summary: c.summary, tone: c.level === 'error' ? 'bad' : 'action' }))}
          />
        </div>
      </div>
    </div>
  )
}

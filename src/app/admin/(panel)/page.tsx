import type { Metadata } from 'next'
import Link from 'next/link'
import { CaretRightIcon, PlusIcon } from '@phosphor-icons/react/ssr'
import { StatusBadge } from '@/components/admin/StatusBadge'
import { OrderStatusBadge, Tag } from '@/components/admin/OrderBits'
import { loadStatus } from '@/lib/admin/load-status'
import { overallLevel } from '@/lib/admin/status'
import { listOrders, orderOverview } from '@/lib/admin/load-orders'
import { leadCounts } from '@/lib/admin/load-leads'
import { createClient } from '@/lib/supabase/server'
import { dualTime } from '@/lib/admin/orders'
import { formatPrice } from '@/lib/format'
import { Metric, Metrics, PageHeader, Panel } from '@/components/admin/AdminUi'
import { deadlineText, SIGNAL_LABEL, summary, verificationDueByOrder, type ClassifiedRow } from '@/lib/admin/conversions'

export const metadata: Metadata = { title: 'Home' }
export const dynamic = 'force-dynamic'

export default async function AdminHomePage() {
  const [{ data, checks }, overview, recent, leads, reviews, conv] = await Promise.all([
    loadStatus(),
    orderOverview(),
    listOrders({ filter: 'all', q: '', page: 1 }),
    leadCounts(),
    createClient().then((db) => db.from('reviews').select('id', { count: 'exact', head: true }).eq('is_approved', false)),
    // Run 25: what the conversion console says needs a person, so it's seen on the first screen.
    createClient().then((db) => db.rpc('admin_conversion_overview')),
  ])
  const convData = (conv.data ?? null) as unknown as { at: string; rows: ClassifiedRow[] } | null
  const convNow = convData?.at ? new Date(convData.at) : new Date()
  const due = verificationDueByOrder(convData?.rows ?? [], convNow)
  const sig = summary(convData?.rows ?? [])
  const readyEvents = sig.metaPurchaseReady + sig.metaDeliveryReady + sig.ga4Ready
  const waiting = [
    { label: 'samples to post', count: leads.samples, href: '/admin/leads?tab=samples' },
    { label: 'messages', count: leads.messages, href: '/admin/leads?tab=messages' },
    { label: 'reviews to check', count: reviews.count ?? 0, href: '/admin/reviews' },
    { label: 'basket reminders', count: leads.baskets, href: '/admin/leads?tab=baskets' },
  ].filter((w) => w.count > 0)
  const overall = overallLevel(checks)
  // The Health card: what needs fixing, in the Status page's words. It grows as tracking and jobs arrive (Phases 14 and 17).
  const problems = checks.filter((c) => c.level !== 'ok')


  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <PageHeader
        title="Overview"
        intro="Orders, what needs you, and the health of the shop."
        actions={
          <Link href="/admin/orders/new" className="flex min-h-11 items-center gap-2 rounded-lg bg-[#140b0e] px-4 text-sm font-semibold text-white hover:text-white">
            <PlusIcon aria-hidden="true" size={18} weight="bold" />
            WhatsApp or phone order
          </Link>
        }
      />

      <Metrics>
        <Metric label="Needs attention" value={overview.attention} note="Waiting or confirmed orders" tone={overview.attention ? 'action' : 'plain'} href="/admin/orders?filter=attention" />
        <Metric label="To verify" value={overview.toVerify} note="Confirmed, not verified by staff" tone={overview.toVerify ? 'action' : 'plain'} href="/admin/orders?filter=verify" />
        <Metric label="To collect" value={formatPrice(overview.openValue)} note={`Open orders after ${formatPrice(overview.openDeposits)} in deposits`} href="/admin/orders?filter=attention" />
        <Metric label="Signals ready" value={readyEvents} note="Meta and GA4 events to review" tone={readyEvents ? 'ready' : 'plain'} href="/admin/meta?state=ready" />
      </Metrics>

      {due.length > 0 && (
        <Panel title="Verify before the deadline" tone="action" id="home-verify">
          <ul className="flex flex-col gap-2 text-sm">
            {due.map((o) => (
              <li key={o.order_id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link href={`/admin/orders/${o.order_id}#next-step`} className="font-mono font-bold underline">
                  {o.reference}
                </Link>
                <span className="tabular-nums">{formatPrice(o.total)}</span>
                <span className="text-zinc-700">
                  {o.deadlines.map((d) => `${SIGNAL_LABEL[d.signal]} by ${deadlineText(d.expires_at, convNow)}`).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-zinc-600">Only after speaking to the customer. Open the order and press Verify.</p>
        </Panel>
      )}

      <p className="text-sm text-zinc-600">
        {overview.held ? `${overview.counts.pending_cod ?? 0} waiting (${overview.held} on hold)` : `${overview.counts.pending_cod ?? 0} waiting`} · {data?.catalogue.active_products ?? 0} products on sale
      </p>

      {waiting.length > 0 && (
        <section aria-label="Waiting for you" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <span className="text-sm font-semibold text-amber-950">Waiting for you:</span>
          {waiting.map((w) => (
            <Link key={w.href} href={w.href} className="flex min-h-10 items-center rounded-full bg-white px-3.5 text-sm font-semibold text-zinc-900 ring-1 ring-amber-200 hover:text-zinc-900">
              {w.count} {w.label}
            </Link>
          ))}
        </section>
      )}

      <section aria-labelledby="health" className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 id="health" className="font-semibold">
            Health
          </h2>
          <StatusBadge level={overall} label={overall === 'warn' ? 'Partly set up' : undefined} />
        </div>
        {problems.length === 0 ? (
          <p className="text-sm text-zinc-600">Everything is working.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {problems.map((c) => (
              <li key={c.key} className="flex items-start gap-2">
                <StatusBadge level={c.level} />
                <span>
                  <strong className="font-semibold">{c.title}:</strong> {c.summary}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/admin/status" className="flex items-center gap-1 self-start text-sm font-semibold text-zinc-700">
          All checks <CaretRightIcon aria-hidden="true" size={14} />
        </Link>
      </section>

      <section aria-labelledby="recent" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="recent" className="font-semibold">
            Latest orders
          </h2>
          <Link href="/admin/orders?filter=all" className="text-sm font-semibold text-zinc-700">
            All orders
          </Link>
        </div>
        {recent.orders.length === 0 ? (
          <p className="rounded-xl bg-white p-5 text-sm text-zinc-600 ring-1 ring-zinc-200">No orders yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-100 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-zinc-200">
            {recent.orders.slice(0, 5).map((o) => (
              <li key={o.id}>
                <Link href={`/admin/orders/${o.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-zinc-900 hover:bg-zinc-50 hover:text-zinc-900">
                  <span className="font-mono text-sm font-semibold">{o.reference}</span>
                  <OrderStatusBadge status={o.status} />
                  {o.is_test && <Tag tone="test">Test</Tag>}
                  <span className="text-sm">{o.customer_name}</span>
                  <span className="ml-auto font-semibold tabular-nums">{formatPrice(o.total_amount)}</span>
                  <span className="basis-full text-xs text-zinc-500">{dualTime(o.created_at)?.uk} UK · {dualTime(o.created_at)?.pk} PK</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

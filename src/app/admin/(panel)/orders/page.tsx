import type { Metadata } from 'next'
import Link from 'next/link'
import { OrderRows } from '@/components/admin/kit/OrderRows'
import { Icon } from '@/components/admin/kit/icons'
import { Chips, EmptyState, Finder, Metric, Metrics, Note, PageHeader, Pager, Pill } from '@/components/admin/kit/ui'
import { SOURCE_LABEL } from '@/components/admin/OrderBits'
import { byOrder, CLASS_TONE, stateLabel, type ClassifiedRow } from '@/lib/admin/conversions'
import { listOrders, orderOverview, PER_PAGE } from '@/lib/admin/load-orders'
import { orderRow } from '@/lib/admin/order-row'
import { FILTERS, isFilter, type FilterKey } from '@/lib/admin/orders'
import { createClient } from '@/lib/supabase/server'
import { formatPrice } from '@/lib/format'

export const metadata: Metadata = { title: 'Orders' }
export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<{ filter?: string; q?: string; page?: string; deleted?: string }> }

export default async function OrdersPage({ searchParams }: Props) {
  const sp = await searchParams
  const q = (sp.q ?? '').slice(0, 60)
  // A search looks across every stage unless a filter was picked as well.
  const filter: FilterKey = isFilter(sp.filter) ? sp.filter : q ? 'all' : 'attention'
  const page = /^\d+$/.test(sp.page ?? '') ? Math.max(1, Number(sp.page)) : 1
  const [{ orders, total }, overview] = await Promise.all([listOrders({ filter, q, page }), orderOverview()])
  // Use the same eligibility decisions as the conversion review screen.
  const db = await createClient()
  const overviewResult = await db.rpc('admin_conversion_overview')
  const snapshot = overviewResult.data as unknown as { rows?: ClassifiedRow[] } | null
  const signals = new Map(byOrder(snapshot?.rows ?? []).map(order => [order.order_id, order.cells]))
  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE))
  const query = (f: FilterKey, p = 1) => {
    const params = new URLSearchParams({ filter: f })
    if (q) params.set('q', q)
    if (p > 1) params.set('page', String(p))
    return params.toString()
  }
  const href = (f: FilterKey, p = 1) => `/admin/orders?${query(f, p)}`
  const countFor = (f: FilterKey) =>
    f === 'unscheduled' || f === 'deposits' ? overview[f] :
    f === 'attention' ? overview.attention : f === 'verify' ? overview.toVerify : f === 'all' ? overview.all : f === 'test' ? overview.test : f === 'hold' ? overview.held : (overview.counts[f] ?? 0)

  const byId = new Map(orders.map((o) => [o.id, o]))

  return (
    <div className="adm-stack">
      <PageHeader
        title="Orders"
        intro={`${overview.all} real ${overview.all === 1 ? 'order' : 'orders'} in all. Test orders have their own filter and are never counted.`}
        actions={
          <>
            <a href={`/admin/orders/export?${query(filter)}`} className="adm-btn" download>
              Download CSV
            </a>
            <Link href="/admin/orders/new" className="adm-btn adm-only-phone" data-kind="primary">
              <Icon name="plus" size={17} /> WhatsApp or phone order
            </Link>
          </>
        }
      />

      {sp.deleted && (
        <Note tone="good" role="status">
          Test order {sp.deleted.slice(0, 20)} deleted.
        </Note>
      )}

      <Metrics label="Orders at a glance" cols={5}>
        <Metric label="Needs attention" value={overview.attention} note="Waiting or confirmed" href={href('attention')} tone={overview.attention ? 'action' : 'plain'} />
        <Metric label="To verify" value={overview.toVerify} note="Waiting for a staff check" href={href('verify')} tone={overview.toVerify ? 'action' : 'plain'} />
        <Metric label="To collect" value={formatPrice(overview.openValue)} note={`After ${formatPrice(overview.openDeposits)} in deposits`} href={href('deposits')} />
        <Metric label="Confirmed" value={overview.counts.confirmed ?? 0} note={`${overview.unscheduled} with no delivery day`} href={href('confirmed')} tone="ready" />
        <Metric label="On hold" value={overview.held} note="Paused, to rebook" href={href('hold')} />
      </Metrics>

      <div className="flex min-w-0 flex-col gap-3">
        <Finder action="/admin/orders" q={q} label="Search orders" placeholder="Reference, name, phone, postcode or email" keep={{ filter: filter !== 'attention' && filter !== 'all' ? filter : undefined }} id="order-search" />
        <Chips label="Filter orders" items={FILTERS.map((f) => ({ href: href(f.key), text: f.label, count: countFor(f.key), on: filter === f.key }))} />
      </div>

      {q && (
        <p className="m-0 text-sm text-zinc-600">
          {total} {total === 1 ? 'order matches' : 'orders match'} “{q}”{filter !== 'all' && ` in ${FILTERS.find((f) => f.key === filter)?.label.toLowerCase()}`}.{' '}
          <Link href={filter !== 'all' && filter !== 'attention' ? `/admin/orders?filter=${filter}` : '/admin/orders'} className="font-semibold text-zinc-900 underline">
            Clear search
          </Link>
        </p>
      )}
      {filter === 'unscheduled' && <Note>Oldest first. Check OrderFlow for an agreed delivery date before calling. A missing preference does not mean delivery is late.</Note>}
      {filter === 'deposits' && <Note>Balances take off recorded deposits only. Check with the driver before collecting payment.</Note>}
      {overviewResult.error && <Note tone="warn">The Meta and Google status of these orders could not be read just now. Everything else is up to date.</Note>}

      {orders.length === 0 ? (
        <EmptyState
          title={q ? 'No orders match that search' : filter === 'attention' ? 'Nothing needs your attention' : 'No orders here'}
          body={q ? 'Try the reference, a surname, or the postcode.' : filter === 'attention' ? 'Every order is delivered or cancelled.' : 'Try a different filter.'}
          action={
            q || filter !== 'attention' ? (
              <Link href="/admin/orders" className="adm-btn">
                Show what needs attention
              </Link>
            ) : undefined
          }
        />
      ) : (
        <OrderRows
          orders={orders.map(orderRow)}
          foot={(row) => {
            const o = byId.get(row.id)!
            return (
              <>
                <Pill tone={o.source === 'website' ? 'quiet' : 'good'}>{SOURCE_LABEL[o.source] ?? o.source}</Pill>
                {o.has_made_to_order && <Pill tone="action">Made to order</Pill>}
                {o.is_test && <Pill>Test</Pill>}
                {o.hold_reason && <Pill className="whitespace-normal">On hold: {o.hold_reason}</Pill>}
                {!o.is_test &&
                  Object.entries(signals.get(o.id) ?? {})
                    // An order nobody has confirmed yet has nothing to send, so its label would say nothing.
                    .filter(([, signal]) => signal.class !== 'not_yet')
                    .map(([key, signal]) => (
                    <Pill key={key} tone={CLASS_TONE[signal.class]}>
                      {key === 'ga4_purchase' ? 'GA4 Purchase' : key === 'meta_purchase' ? 'Meta Purchase' : 'Meta Delivered'}: {stateLabel(signal)}
                    </Pill>
                  ))}
              </>
            )
          }}
        />
      )}
      <Pager page={page} last={lastPage} href={(p) => href(filter, p)} />
    </div>
  )
}

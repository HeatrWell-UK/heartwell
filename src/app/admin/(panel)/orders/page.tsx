import { byOrder, stateLabel, CLASS_TONE, type ClassifiedRow } from '@/lib/admin/conversions'
import type { Metadata } from 'next'
import Link from 'next/link'
import { CaretRightIcon, MagnifyingGlassIcon, PlusIcon, TrayIcon } from '@phosphor-icons/react/ssr'
import { OrderStatusBadge, SOURCE_LABEL, Tag } from '@/components/admin/OrderBits'
import { listOrders, orderOverview, PER_PAGE } from '@/lib/admin/load-orders'
import { createClient } from '@/lib/supabase/server'
import { dualTime, FILTERS, isFilter, whatsAppTo, type FilterKey } from '@/lib/admin/orders'
import { formatPrice } from '@/lib/format'
import { cn } from '@/lib/cn'

export const metadata: Metadata = { title: 'Orders' }
export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<{ filter?: string; q?: string; page?: string; deleted?: string }> }

export default async function OrdersPage({ searchParams }: Props) {
  const sp = await searchParams
  const filter: FilterKey = isFilter(sp.filter) ? sp.filter : 'attention'
  const q = (sp.q ?? '').slice(0, 60)
  const page = /^\d+$/.test(sp.page ?? '') ? Math.max(1, Number(sp.page)) : 1
  const [{ orders, total }, overview] = await Promise.all([listOrders({ filter, q, page }), orderOverview()])
  // Use the same eligibility decisions as the conversion review screen.
  const db = await createClient()
  const overviewResult = await db.rpc('admin_conversion_overview')
  const snapshot = overviewResult.data as unknown as { rows?: ClassifiedRow[] } | null
  const signals = new Map(byOrder(snapshot?.rows ?? []).map(order => [order.order_id, order.cells]))
  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE))
  const href = (f: FilterKey, p = 1) => {
    const params = new URLSearchParams({ filter: f })
    if (q) params.set('q', q)
    if (p > 1) params.set('page', String(p))
    return `/admin/orders?${params.toString()}`
  }
  const countFor = (f: FilterKey) =>
    f === 'unscheduled' || f === 'deposits' ? overview[f] :
    f === 'attention' ? overview.attention : f === 'verify' ? overview.toVerify : f === 'all' ? overview.all : f === 'test' ? overview.test : f === 'hold' ? overview.held : (overview.counts[f] ?? 0)

  return (
    <div className="flex flex-col gap-3 lg:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 lg:text-3xl">Orders</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {overview.all} real orders · {overview.test} test
          </p>
        </div>
        <Link href="/admin/orders/new" className="flex min-h-11 items-center gap-2 rounded-lg bg-[#140b0e] px-4 text-sm font-semibold text-white hover:text-white">
          <PlusIcon aria-hidden="true" size={18} weight="bold" />
          WhatsApp or phone order
        </Link>
      </header>

      {sp.deleted && <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-200">Test order {sp.deleted} deleted.</p>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <Tile href={href('attention')} label="Needs attention" value={String(overview.attention)} note="Waiting or confirmed" dark />
        <Tile href={href('attention')} label="To collect" value={formatPrice(overview.openValue)} note={`Open orders after ${formatPrice(overview.openDeposits)} in deposits`} />
        <Tile href={href('confirmed')} label="To deliver" value={String(overview.counts.confirmed ?? 0)} note={`Confirmed · ${overview.confirmedWithDate} with a preferred day`} />
        <Tile href={href('unscheduled')} label="Follow up" value={String(overview.unscheduled)} note="No preferred day · oldest first" />
        <Tile href={href('hold')} label="On hold" value={String(overview.held)} note="Can’t reach them, or asked to wait" />
        <Tile href={href('verify')} label="To verify" value={String(overview.toVerify)} note="Confirmed or delivered, awaiting staff review" />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold">
        <Link className="underline underline-offset-4" href={href('deposits')}>Deposits ({overview.deposits})</Link>
        <Link className="underline underline-offset-4" href="/admin/meta">Conversion deadlines</Link>
      </div>
      {filter === 'unscheduled' && <p className="text-sm">Oldest first. Check Orderflow for an agreed delivery date before calling. A missing preference does not mean delivery is late.</p>}
      {filter === 'deposits' && <p className="text-sm">Balances deduct recorded deposits only. Reconcile with the driver before collecting payment.</p>}
      <form action="/admin/orders" className="flex gap-2" role="search">
        <input type="hidden" name="filter" value={filter} />
        <label htmlFor="order-search" className="sr-only">
          Search orders
        </label>
        <input
          id="order-search"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Ref, name, phone, postcode or email"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-[16px] focus:border-zinc-900 focus:outline-none"
        />
        <button type="submit" className="flex min-h-11 items-center gap-2 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white">
          <MagnifyingGlassIcon aria-hidden="true" size={18} />
          <span className="sr-only sm:not-sr-only">Search</span>
        </button>
      </form>

      <nav aria-label="Order filters" className="no-scrollbar -mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
        <ul className="flex gap-2">
          {FILTERS.map((f) => (
            <li key={f.key} className="shrink-0">
              <Link
                href={href(f.key)}
                aria-current={filter === f.key ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold',
                  filter === f.key ? 'bg-zinc-900 text-white hover:text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:text-zinc-900',
                )}
              >
                {f.label}
                <span className={cn('rounded-full px-1.5 text-xs', filter === f.key ? 'bg-white/15' : 'bg-zinc-100 text-zinc-500')}>{countFor(f.key)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {q && (
        <p className="text-sm text-zinc-600">
          {total} {total === 1 ? 'order matches' : 'orders match'} “{q}” in {FILTERS.find((f) => f.key === filter)?.label.toLowerCase()}.{' '}
          <Link href={`/admin/orders?filter=${filter}`} className="font-semibold text-zinc-900 underline">
            Clear search
          </Link>
        </p>
      )}

      {orders.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-white py-12 text-center ring-1 ring-zinc-200">
          <TrayIcon aria-hidden="true" size={40} className="text-zinc-300" />
          <p className="font-semibold">{filter === 'attention' && !q ? 'Nothing needs your attention' : 'No orders here'}</p>
          <p className="text-sm text-zinc-500">{filter === 'attention' && !q ? 'Every order is delivered or cancelled.' : 'Try another filter or search.'}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {orders.map((o) => {
            const placed = dualTime(o.created_at)
            const items = o.order_items.reduce((n, i) => n + i.quantity, 0)
            // Opens the chat; the ready-written message for each status is on the order's page.
            const wa = whatsAppTo(o.customer_phone)
            return (
              <li key={o.id} className="rounded-xl bg-white shadow-sm ring-1 ring-zinc-200">
                <Link href={`/admin/orders/${o.id}`} className="flex flex-col gap-2 p-4 text-zinc-900 hover:text-zinc-900">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold">{o.reference}</span>
                    <OrderStatusBadge status={o.status} />
                    {overviewResult.error && !o.is_test && <Tag tone="warn">Conversion status unavailable</Tag>}
                    {o.held_at && <Tag tone="hold">Hold</Tag>}
                    {o.source !== 'website' && <Tag tone="source">{SOURCE_LABEL[o.source] ?? o.source}</Tag>}
                    {o.has_made_to_order && <Tag tone="warn">Made to order</Tag>}
                    {o.is_test && <Tag tone="test">Test</Tag>}
                    <CaretRightIcon aria-hidden="true" size={16} className="ml-auto text-zinc-400" />
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="font-semibold">
                      {o.customer_name} <span className="font-normal text-zinc-500">· {o.postcode}</span>
                    </span>
                    <span className="font-display text-lg font-bold tabular-nums">{formatPrice(o.total_amount)}</span>
                  </div>
                  <p className="text-xs text-zinc-500">
                    {items} {items === 1 ? 'item' : 'items'}
                    {placed && ` · placed ${placed.uk} UK · ${placed.pk} PK`}
                    {o.preferred_delivery_date && ` · wants ${o.preferred_delivery_date}`}
                  </p>
                  {Number(o.deposit_paid) > 0 && (
                    <p className="text-sm font-medium text-zinc-700">
                      Deposit {formatPrice(o.deposit_paid)}
                      {['pending_cod', 'confirmed', 'processing', 'shipped'].includes(o.status) &&
                        ` · Balance ${formatPrice(Math.max(0, o.total_amount - o.deposit_paid))}`}
                    </p>
                  )}
                  {!o.is_test && signals.has(o.id) && (
                    <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-2">
                      {Object.entries(signals.get(o.id) ?? {}).map(([key, row]) => (
                        <Tag key={key} tone={['action', 'bad'].includes(CLASS_TONE[row.class]) ? 'warn' : 'plain'}>
                          {key === 'ga4_purchase' ? 'GA4 purchase' : key === 'meta_purchase' ? 'Meta purchase' : 'Meta delivery'}
                          {' · '}{stateLabel(row)}
                        </Tag>
                      ))}
                    </div>
                  )}
                  {o.hold_reason && <p className="text-xs font-semibold text-sky-900">On hold: {o.hold_reason}</p>}
                </Link>
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center border-t border-zinc-100 text-sm font-semibold text-emerald-700">
                    WhatsApp {o.customer_name.split(/\s+/)[0]}
                  </a>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {lastPage > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3">
          {page > 1 ? (
            <Link href={href(filter, page - 1)} className="rounded-lg bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-zinc-200">
              Newer
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-zinc-500">
            Page {page} of {lastPage}
          </span>
          {page < lastPage ? (
            <Link href={href(filter, page + 1)} className="rounded-lg bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-zinc-200">
              Older
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  )
}

function Tile({ href, label, value, note, dark }: { href: string; label: string; value: string; note: string; dark?: boolean }) {
  return (
    <Link href={href} className={cn('rounded-xl p-2.5 shadow-sm sm:p-3', dark ? 'bg-[#140b0e] text-white hover:text-white' : 'bg-white text-zinc-900 ring-1 ring-zinc-200 hover:text-zinc-900')}>
      <span className={cn('block text-xs font-semibold uppercase tracking-wider', dark ? 'text-zinc-400' : 'text-zinc-500')}>{label}</span>
      <span className={cn('block text-xl sm:text-2xl font-bold tabular-nums', dark && 'text-gold-pale')}>{value}</span>
      <span className={cn('mt-0.5 block text-xs', dark ? 'text-zinc-400' : 'text-zinc-500')}>{note}</span>
    </Link>
  )
}

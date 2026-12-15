import type { Metadata } from 'next'
import Link from 'next/link'
import { OrderStatusBadge } from '@/components/admin/OrderBits'
import { Chips, EmptyState, Metric, Metrics, PageHeader, Panel, Pill } from '@/components/admin/AdminUi'
import { createClient } from '@/lib/supabase/server'
import { dualTime } from '@/lib/admin/workstation'
import { formatPrice } from '@/lib/format'
import {
  byOrder,
  CLASS_TONE,
  deadlineText,
  explain,
  groupOf,
  previewFor,
  SIGNAL_LABEL,
  SIGNALS,
  signalOf,
  STATE_GROUPS,
  stateLabel,
  summary,
  timeLeft,
  verificationDueByOrder,
  type ClassifiedRow,
  type DispatchLog,
  type SendKind,
  type Signal,
  type StateGroup,
} from '@/lib/admin/conversions'
import { SendEligible, type KindPreview } from './SendEligible'
import { requeueMissing } from './actions'

export const metadata: Metadata = { title: 'Conversions' }
export const dynamic = 'force-dynamic'

// Admin → Conversions. Run 19/19B built the ledger: the database lists every event each real order
// should have (Meta Purchase, GA4 purchase, Meta OrderDelivered once delivered) and says why each can
// or can't go; staff send only exact, re-checked ids. Run 25 shows it ORDER BY ORDER: one real order is
// one row, each platform its own column with its own state, reason and deadline. The event-by-event
// audit stays one tab away (view=events).

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

interface OutboxExtra {
  id: string
  sent_at: string | null
  response: unknown
  error: unknown
}
interface OrderExtra {
  id: string
  status: string
  source: string
  tracking_consent: string | null
  ga_client_id: string | null
  confirmed_by: string | null
  fbclid: string | null
  utm_source: string | null
  utm_content: string | null
  manual_acquisition_source: string | null
}

function received(platform: string, response: unknown): string {
  if (platform === 'ga4') return 'GA4 accepted the request (no per-event receipt; not proof it was reported)'
  if (!response || typeof response !== 'object') return 'Sent'
  const r = response as Record<string, unknown>
  const n = r.events_received ?? (r.body as Record<string, unknown> | undefined)?.events_received
  return typeof n === 'number' ? `Meta received ${n}` : 'Sent'
}

function source(o: OrderExtra | null | undefined): string {
  if (!o) return 'Unknown'
  const ad = o.utm_content?.match(/H0[1-6]/)?.[0]
  if (o.fbclid || ad) return `Meta ad${ad ? ` ${ad}` : ''} (tracked)`
  if (o.utm_source) return `Tag: ${o.utm_source}`
  if (o.manual_acquisition_source) return `Staff said: ${o.manual_acquisition_source}`
  return 'Unknown'
}

const SIGNAL_PARAM: Record<string, Signal> = { meta_purchase: 'meta_purchase', ga4_purchase: 'ga4_purchase', meta_delivered: 'meta_delivered' }

export default async function ConversionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  const view = one(params.view) === 'events' ? 'events' : 'orders'
  const signal = SIGNAL_PARAM[one(params.signal)] ?? null
  const state = (STATE_GROUPS.some((g) => g.key === one(params.state)) ? one(params.state) : null) as StateGroup | null
  const q = one(params.q).trim().toUpperCase().slice(0, 30)
  const db = await createClient()
  const [overview, extras, orders] = await Promise.all([
    db.rpc('admin_conversion_overview'),
    db.from('conversion_outbox').select('id, sent_at, response, error').order('created_at', { ascending: false }).range(0, 1999),
    db.from('orders').select('id, status, source, tracking_consent, ga_client_id, confirmed_by, fbclid, utm_source, utm_content, manual_acquisition_source').eq('is_test', false).range(0, 4999),
  ])
  if (overview.error) throw new Error(`Conversions: ${overview.error.message}`)
  if (extras.error) throw new Error(`Conversions: ${extras.error.message}`)
  if (orders.error) throw new Error(`Conversions: ${orders.error.message}`)
  const data = overview.data as unknown as { at: string; rows: ClassifiedRow[]; log: DispatchLog[] }
  const all = data.rows ?? []
  const byId = new Map(((extras.data ?? []) as unknown as OutboxExtra[]).map((x) => [x.id, x]))
  const orderOf = new Map(((orders.data ?? []) as unknown as OrderExtra[]).map((o) => [o.id, o]))
  const now = new Date(data.at)

  const totals = summary(all)
  const due = verificationDueByOrder(all, now)
  const previews: KindPreview[] = (['purchase', 'delivered', 'ga4', 'all'] as SendKind[]).map((kind) => {
    const p = previewFor(all, kind)
    return {
      kind,
      excluded: p.excluded,
      later: p.later,
      batch: p.batch.map((r) => ({ id: r.outbox_id as string, ref: r.reference ?? '—', event: `${r.platform}:${r.event_name}`, expiresAt: r.expires_at })),
    }
  })

  // Filters apply to events; the order view keeps an order when any of its (filtered) events match.
  const matches = (r: ClassifiedRow) => (!signal || signalOf(r) === signal) && (!state || groupOf(r.class) === state) && (!q || (r.reference ?? '').includes(q))
  const rows = all.filter(matches)
  const orderRows = byOrder(rows)
  const countState = (g: StateGroup) => {
    const hit = all.filter((r) => (!signal || signalOf(r) === signal) && groupOf(r.class) === g)
    return view === 'orders' ? new Set(hit.map((r) => r.order_id)).size : hit.length
  }

  const link = (change: Record<string, string | null>) => {
    const s = new URLSearchParams({ ...(view !== 'orders' ? { view } : {}), ...(signal ? { signal } : {}), ...(state ? { state } : {}), ...(q ? { q } : {}) })
    for (const [k, v] of Object.entries(change)) {
      if (!v) s.delete(k)
      else s.set(k, v)
    }
    const str = s.toString()
    return str ? `/admin/meta?${str}` : '/admin/meta'
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Conversions"
        intro={
          <>
            Each real order can send up to three signals: a <strong>Meta Purchase</strong>, a <strong>GA4 Purchase</strong> and, once delivered, a <strong>Meta Delivery</strong>. Each
            platform is checked on its own: Meta needs advertising consent, GA4 needs Analytics consent, and a Purchase also needs the order verified by staff. Nothing is
            re-dated or sent twice, and “queued” is never the same as accepted.
          </>
        }
      />

      <Metrics cols={5}>
        <Metric label="Meta Purchases ready" value={totals.metaPurchaseReady} note="events" tone={totals.metaPurchaseReady ? 'ready' : 'plain'} href={link({ view: null, signal: 'meta_purchase', state: 'ready' })} />
        <Metric label="Meta Deliveries ready" value={totals.metaDeliveryReady} note="events" tone={totals.metaDeliveryReady ? 'ready' : 'plain'} href={link({ view: null, signal: 'meta_delivered', state: 'ready' })} />
        <Metric label="GA4 Purchases ready" value={totals.ga4Ready} note="events" tone={totals.ga4Ready ? 'ready' : 'plain'} href={link({ view: null, signal: 'ga4_purchase', state: 'ready' })} />
        <Metric label="Orders needing staff" value={totals.ordersNeedingStaff} note="unique orders" tone={totals.ordersNeedingStaff ? 'action' : 'plain'} href={link({ view: null, signal: null, state: 'staff' })} />
        <Metric label="Failed, retrying" value={totals.failedEvents} note="events" tone={totals.failedEvents ? 'bad' : 'plain'} href={link({ view: 'events', signal: null, state: 'failed' })} />
      </Metrics>

      {due.length > 0 && (
        <Panel title={`Verify with the customer (${due.length} ${due.length === 1 ? 'order' : 'orders'})`} tone="action" id="verify-due">
          <p className="text-sm text-zinc-700">
            These orders are confirmed and their customers allowed measurement, but nobody on staff has verified them yet, so their Purchase can’t be sent. Speak to the
            customer; if the order is right, open it and press <strong>Verify: I’ve spoken to the customer</strong>. Don’t verify an order you haven’t checked.
          </p>
          <ul className="flex flex-col divide-y divide-amber-100">
            {due.map((o) => (
              <li key={o.order_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2" data-due={o.reference ?? ''}>
                <Link href={`/admin/orders/${o.order_id}`} className="font-mono text-[15px] font-bold underline">
                  {o.reference}
                </Link>
                <span className="tabular-nums">{formatPrice(o.total)}</span>
                <span className="flex flex-col text-sm">
                  {o.deadlines.map((d) => (
                    <span key={d.signal}>
                      <strong>{SIGNAL_LABEL[d.signal]}</strong> by {deadlineText(d.expires_at, now)}
                    </span>
                  ))}
                </span>
                <Link href={`/admin/orders/${o.order_id}#next-step`} className="ml-auto flex min-h-10 items-center rounded-lg bg-zinc-900 px-3 text-sm font-semibold text-white hover:text-white">
                  Open to verify
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <SendEligible previews={previews} />

      <section className="flex flex-col gap-3">
        <Chips
          label="View"
          items={[
            { href: link({ view: null }), text: 'By order', on: view === 'orders' },
            { href: link({ view: 'events' }), text: 'Event audit', on: view === 'events' },
          ]}
        />
        <Chips
          label="Signal"
          items={[
            { href: link({ signal: null }), text: 'All signals', on: !signal },
            ...SIGNALS.map((s) => ({ href: link({ signal: s }), text: SIGNAL_LABEL[s], on: signal === s })),
          ]}
        />
        <Chips
          label="State"
          items={[
            { href: link({ state: null }), text: view === 'orders' ? 'All orders' : 'All events', on: !state },
            ...STATE_GROUPS.map((g) => ({ href: link({ state: g.key }), text: g.label, count: countState(g.key), on: state === g.key })),
          ]}
        />
        <form action="/admin/meta" className="flex flex-wrap gap-2" role="search">
          {view !== 'orders' && <input type="hidden" name="view" value={view} />}
          {signal && <input type="hidden" name="signal" value={signal} />}
          {state && <input type="hidden" name="state" value={state} />}
          <label htmlFor="meta-q" className="sr-only">
            Search by order reference
          </label>
          <input id="meta-q" name="q" defaultValue={q} placeholder="HW-100…" className="min-h-11 rounded-lg px-3 text-[16px] ring-1 ring-zinc-300" />
          <button type="submit" className="min-h-11 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white">
            Search
          </button>
        </form>
        <p className="text-xs text-zinc-600">
          {view === 'orders'
            ? `${orderRows.length} ${orderRows.length === 1 ? 'order' : 'orders'} (${rows.length} ${rows.length === 1 ? 'event' : 'events'})`
            : `${rows.length} ${rows.length === 1 ? 'event' : 'events'}`}
        </p>
      </section>

      {view === 'orders' ? (
        orderRows.length === 0 ? (
          <EmptyState title="No orders match" body="Try another signal or state, or clear the search." />
        ) : (
          <ul className="flex flex-col gap-3">
            {orderRows.map((o) => {
              const ord = orderOf.get(o.order_id)
              return (
                <li key={o.order_id} className="rounded-xl border border-zinc-200 bg-white shadow-sm" data-order-row={o.reference ?? ''}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-zinc-100 px-4 py-3">
                    <Link href={`/admin/orders/${o.order_id}`} className="font-mono text-[15px] font-bold">
                      {o.reference}
                    </Link>
                    {ord && <OrderStatusBadge status={ord.status} />}
                    <span className="font-semibold tabular-nums">{formatPrice(o.total)}</span>
                    {ord?.confirmed_by === 'customer' && <span className="text-xs text-zinc-600">confirmed by the customer’s own link</span>}
                    <span className="ml-auto text-xs text-zinc-600">Source: {source(ord)}</span>
                  </div>
                  <div className="grid gap-px bg-zinc-100 sm:grid-cols-3">
                    {SIGNALS.map((s) => {
                      const r = o.cells[s]
                      return (
                        <div key={s} className="flex flex-col gap-1.5 bg-white p-3 text-sm" data-signal={s}>
                          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">{SIGNAL_LABEL[s]}</span>
                          {r ? (
                            <SignalCell r={r} now={now} outbox={r.outbox_id ? byId.get(r.outbox_id) : undefined} />
                          ) : (
                            <span className="text-zinc-500">{s === 'meta_delivered' ? 'Not delivered yet' : 'Hidden by the filter'}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </li>
              )
            })}
          </ul>
        )
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full min-w-[860px] text-left text-sm">
            <caption className="sr-only">Every conversion event, one row each</caption>
            <thead>
              <tr className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-600">
                <th className="p-3">Order</th>
                <th className="p-3">Signal</th>
                <th className="p-3">State</th>
                <th className="p-3">Why</th>
                <th className="p-3">Order status</th>
                <th className="p-3">Consent for this platform</th>
                <th className="p-3">Source evidence</th>
                <th className="p-3">Deadline / receipt</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const x = r.outbox_id ? byId.get(r.outbox_id) : undefined
                const o = orderOf.get(r.order_id)
                const s = signalOf(r)
                return (
                  <tr key={`${r.outbox_id ?? r.order_id}-${r.platform}-${r.event_name}`} className="border-b border-zinc-100 align-top last:border-0">
                    <td className="p-3">
                      <Link href={`/admin/orders/${r.order_id}`} className="font-mono font-semibold">
                        {r.reference}
                      </Link>
                    </td>
                    <td className="p-3">{s ? SIGNAL_LABEL[s] : `${r.platform} ${r.event_name}`}</td>
                    <td className="p-3">
                      <Pill tone={CLASS_TONE[r.class]}>{stateLabel(r)}</Pill>
                      {r.row_status === 'none' && <div className="mt-1 text-xs text-zinc-500">no queue row</div>}
                    </td>
                    <td className="max-w-[16rem] p-3 text-xs text-zinc-600">
                      {r.reason}
                      {x?.error ? <div className="mt-1 text-red-700">{JSON.stringify(x.error).slice(0, 140)}</div> : null}
                    </td>
                    <td className="p-3">
                      {o && <OrderStatusBadge status={o.status} />}
                      <div className="mt-1 text-xs text-zinc-500">{formatPrice(Number(r.total))}</div>
                    </td>
                    <td className="p-3 text-xs">
                      {r.platform === 'ga4'
                        ? o?.source !== 'website'
                          ? 'Analytics: not recorded (manual order)'
                          : o?.ga_client_id
                            ? 'Analytics: Google ID recorded at checkout'
                            : 'Analytics: no Google ID recorded'
                        : `Advertising at checkout: ${o?.tracking_consent ?? 'unknown'}`}
                    </td>
                    <td className="p-3 text-xs">{source(o)}</td>
                    <td className="p-3 text-xs">
                      {r.class === 'sent' || r.class === 'accepted'
                        ? `${received(r.platform, x?.response)}${x?.sent_at ? ` · ${dualTime(x.sent_at)}` : ''}`
                        : ['cancelled', 'not_yet', 'consent_missing', 'skipped', 'expired'].includes(r.class)
                          ? '—'
                          : deadlineText(r.expires_at, now)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="p-6 text-sm text-zinc-600">Nothing matches these filters.</p>}
        </div>
      )}

      {data.log.length > 0 && (
        <Panel title="Dispatch log (each press of a send button)" id="send-log">
          <ul className="flex flex-col gap-1 text-xs">
            {data.log.map((l) => (
              <li key={l.id}>
                {dualTime(l.at)} · {l.kind} · queued {l.queued}
                {l.queued_refs.length > 0 && ` (${l.queued_refs.map((x) => `${x.ref} ${x.event}`).join(', ')})`}
                {Array.isArray((l.excluded as { refused?: unknown[] })?.refused) && (l.excluded as { refused: unknown[] }).refused.length > 0
                  ? ` · refused ${(l.excluded as { refused: unknown[] }).refused.length}`
                  : ''}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}

function SignalCell({ r, now, outbox }: { r: ClassifiedRow; now: Date; outbox?: OutboxExtra }) {
  const why = explain(r)
  const open = ['eligible', 'needs_verification', 'missing_queue', 'failed', 'in_progress'].includes(r.class)
  return (
    <>
      <Pill tone={CLASS_TONE[r.class]} className="self-start">
        {stateLabel(r)}
      </Pill>
      {open && r.expires_at && <span className="text-xs text-zinc-700">Deadline: {deadlineText(r.expires_at, now)}</span>}
      {(r.class === 'sent' || r.class === 'accepted') && <span className="text-xs text-zinc-600">{received(r.platform, outbox?.response)}</span>}
      {why ? (
        <details className="text-xs text-zinc-700">
          <summary className="cursor-pointer font-semibold">{why.staffCan ? 'What to do' : 'Why'}</summary>
          <dl className="mt-1 flex flex-col gap-1">
            <div>
              <dt className="inline font-semibold">Missing: </dt>
              <dd className="inline">{why.missing}</dd>
            </div>
            <div>
              <dt className="inline font-semibold">Why it matters: </dt>
              <dd className="inline">{why.why}</dd>
            </div>
            <div>
              <dt className="inline font-semibold">Staff can fix it: </dt>
              <dd className="inline">{why.staffCan ? 'Yes' : 'No'}</dd>
            </div>
            {why.action && (
              <div>
                <dt className="inline font-semibold">Action: </dt>
                <dd className="inline">{why.action}</dd>
              </div>
            )}
          </dl>
        </details>
      ) : (
        r.class !== 'sent' && r.class !== 'accepted' && <span className="text-xs text-zinc-600">{r.class === 'eligible' ? `Ready. ${timeLeft(r.expires_at, now)}.` : r.reason}</span>
      )}
      {r.class === 'missing_queue' && (
        <form action={requeueMissing}>
          <input type="hidden" name="order_id" value={r.order_id} />
          <input type="hidden" name="platform" value={r.platform} />
          <input type="hidden" name="event" value={r.event_name} />
          <button type="submit" className="min-h-10 rounded-lg bg-white px-3 text-xs font-semibold ring-1 ring-zinc-300">
            Queue (held, original ID)
          </button>
        </form>
      )}
    </>
  )
}

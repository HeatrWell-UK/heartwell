import type { Metadata } from 'next'
import Link from 'next/link'
import { OrderStatusBadge, Tag } from '@/components/admin/OrderBits'
import { createClient } from '@/lib/supabase/server'
import { dualTime } from '@/lib/admin/workstation'
import { formatPrice } from '@/lib/format'
import {
  CLASS_FILTERS,
  CLASS_LABEL,
  previewFor,
  timeLeft,
  verificationDue,
  type ClassifiedRow,
  type ConversionClass,
  type DispatchLog,
  type SendKind,
} from '@/lib/admin/conversions'
import { SendEligible, type KindPreview } from './SendEligible'
import { requeueMissing } from './actions'

export const metadata: Metadata = { title: 'Conversions' }
export const dynamic = 'force-dynamic'

// Admin → Conversions (Run 19, ledger in Run 19B). The database lists every
// event each real order should have (Meta Purchase, GA4 purchase, Meta
// OrderDelivered once delivered), queued or not, and says why each can or
// can't go. "Send eligible" queues only the exact ids staff confirm (max 25);
// single Send / Hold / Don't send stay on each order.

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const EVENTS = ['all', 'Purchase', 'OrderDelivered', 'ga4'] as const
const EVENT_LABEL: Record<(typeof EVENTS)[number], string> = { all: 'All', Purchase: 'Meta Purchase', OrderDelivered: 'Meta delivered', ga4: 'GA4 purchase' }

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
  fbclid: string | null
  utm_source: string | null
  utm_content: string | null
  manual_acquisition_source: string | null
}

function received(platform: string, response: unknown): string {
  if (platform === 'ga4') return 'Google took it (no reply body; delivery only)'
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

export default async function ConversionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  const event = (EVENTS as readonly string[]).includes(one(params.event)) ? (one(params.event) as (typeof EVENTS)[number]) : 'all'
  const cls = (CLASS_FILTERS as string[]).includes(one(params.class)) ? (one(params.class) as ConversionClass) : null
  const q = one(params.q).trim().toUpperCase().slice(0, 30)
  const db = await createClient()
  const [overview, extras, orders] = await Promise.all([
    db.rpc('admin_conversion_overview'),
    db.from('conversion_outbox').select('id, sent_at, response, error').order('created_at', { ascending: false }).range(0, 1999),
    db.from('orders').select('id, status, source, tracking_consent, fbclid, utm_source, utm_content, manual_acquisition_source').eq('is_test', false).range(0, 4999),
  ])
  if (overview.error) throw new Error(`Conversions: ${overview.error.message}`)
  if (extras.error) throw new Error(`Conversions: ${extras.error.message}`)
  if (orders.error) throw new Error(`Conversions: ${orders.error.message}`)
  const data = overview.data as unknown as { at: string; rows: ClassifiedRow[]; log: DispatchLog[] }
  const all = data.rows ?? []
  const byId = new Map(((extras.data ?? []) as unknown as OutboxExtra[]).map((x) => [x.id, x]))
  const byOrder = new Map(((orders.data ?? []) as unknown as OrderExtra[]).map((o) => [o.id, o]))
  const now = new Date(data.at)

  const inEvent = (r: ClassifiedRow) => event === 'all' || (event === 'ga4' ? r.platform === 'ga4' : r.platform === 'meta' && r.event_name === event)
  const rows = all.filter((r) => inEvent(r) && (!cls || r.class === cls) && (!q || (r.reference ?? '').includes(q)))
  const count = (c: ConversionClass) => all.filter((r) => inEvent(r) && r.class === c).length
  const previews: KindPreview[] = (['purchase', 'delivered', 'ga4', 'all'] as SendKind[]).map((kind) => {
    const p = previewFor(all, kind)
    return {
      kind,
      excluded: p.excluded,
      later: p.later,
      batch: p.batch.map((r) => ({ id: r.outbox_id as string, ref: r.reference ?? '—', event: `${r.platform}:${r.event_name}`, expiresAt: r.expires_at })),
    }
  })
  const due = verificationDue(all, now)
  const link = (change: Record<string, string | null>) => {
    const s = new URLSearchParams({ ...(event !== 'all' ? { event } : {}), ...(cls ? { class: cls } : {}), ...(q ? { q } : {}) })
    for (const [k, v] of Object.entries(change)) {
      if (!v || v === 'all') s.delete(k)
      else s.set(k, v)
    }
    const str = s.toString()
    return str ? `/admin/meta?${str}` : '/admin/meta'
  }
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${on ? 'bg-zinc-900 text-white ring-zinc-900' : 'bg-white text-zinc-700 ring-zinc-200 hover:ring-zinc-300'}`

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight lg:text-4xl">Conversions</h1>
        <p className="text-[15px] text-zinc-600">
          Every event each real order should have, queued or not, and why each can or can’t go. A Purchase needs <strong>staff verification</strong>; Meta needs advertising
          consent and an event under 7 days old; GA4 needs Analytics consent recorded at website checkout and is closed at 71 hours (a safety margin: GA4 re-dates events over 72
          hours). Times are never changed and nothing is sent twice. “Accepted” means Meta confirmed receipt; queued is not accepted.
        </p>
      </header>

      {due.length > 0 && (
        <section role="note" aria-labelledby="verify-due" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-200">
          <h2 id="verify-due" className="font-bold">
            Verify these with the customer before Meta’s window closes
          </h2>
          <p className="mt-1">They have advertising consent. Their Purchase is queued only once staff verify the order (on its order page).</p>
          <ul className="mt-2 flex flex-col gap-1">
            {due.map((r) => (
              <li key={r.order_id} className="flex flex-wrap gap-x-3">
                <Link href={`/admin/orders/${r.order_id}`} className="font-mono font-semibold underline">
                  {r.reference}
                </Link>
                <span>{formatPrice(Number(r.total))}</span>
                <span className="font-semibold">{timeLeft(r.expires_at, now)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SendEligible previews={previews} />

      <section className="flex flex-col gap-3">
        <nav aria-label="Event" className="flex flex-wrap gap-1.5">
          {EVENTS.map((e) => (
            <Link key={e} href={link({ event: e })} className={chip(event === e)}>
              {EVENT_LABEL[e]}
            </Link>
          ))}
        </nav>
        <nav aria-label="State" className="flex flex-wrap gap-1.5">
          <Link href={link({ class: null })} className={chip(!cls)}>
            All
          </Link>
          {CLASS_FILTERS.map((c) => (
            <Link key={c} href={link({ class: c })} className={chip(cls === c)}>
              {CLASS_LABEL[c]} <span className="tabular-nums">{count(c)}</span>
            </Link>
          ))}
        </nav>
        <form action="/admin/meta" className="flex flex-wrap gap-2">
          {event !== 'all' && <input type="hidden" name="event" value={event} />}
          {cls && <input type="hidden" name="class" value={cls} />}
          <label htmlFor="meta-q" className="sr-only">
            Search by order reference
          </label>
          <input id="meta-q" name="q" defaultValue={q} placeholder="HW-100…" className="min-h-10 rounded-lg px-3 text-[16px] ring-1 ring-zinc-300" />
          <button type="submit" className="min-h-10 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white">
            Search
          </button>
        </form>
      </section>

      <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-zinc-200">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500">
              <th className="p-3">Order</th>
              <th className="p-3">Event</th>
              <th className="p-3">State</th>
              <th className="p-3">Why</th>
              <th className="p-3">Order</th>
              <th className="p-3">Consent</th>
              <th className="p-3">Source evidence</th>
              <th className="p-3">Window / receipt</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const x = r.outbox_id ? byId.get(r.outbox_id) : undefined
              const o = byOrder.get(r.order_id)
              const err = x?.error ? JSON.stringify(x.error).slice(0, 140) : null
              return (
                <tr key={`${r.outbox_id ?? r.order_id}-${r.platform}-${r.event_name}`} className="border-b border-zinc-100 align-top last:border-0">
                  <td className="p-3">
                    <Link href={`/admin/orders/${r.order_id}`} className="font-mono font-semibold">
                      {r.reference}
                    </Link>
                  </td>
                  <td className="p-3">{r.platform === 'ga4' ? 'GA4 purchase' : r.event_name === 'OrderDelivered' ? 'Meta delivered' : 'Meta Purchase'}</td>
                  <td className="p-3">
                    <Tag tone={['eligible', 'needs_verification', 'failed', 'missing_queue'].includes(r.class) ? 'warn' : r.class === 'on_hold' ? 'hold' : 'plain'}>{CLASS_LABEL[r.class] ?? r.class}</Tag>
                    {r.row_status === 'none' && <div className="mt-1 text-xs text-zinc-500">no queue row</div>}
                    {r.class === 'missing_queue' && (
                      <form action={requeueMissing} className="mt-2">
                        <input type="hidden" name="order_id" value={r.order_id} />
                        <input type="hidden" name="platform" value={r.platform} />
                        <input type="hidden" name="event" value={r.event_name} />
                        <button type="submit" className="min-h-9 rounded-lg bg-white px-2 text-xs font-semibold ring-1 ring-zinc-300">
                          Queue (held, original ID)
                        </button>
                      </form>
                    )}
                  </td>
                  <td className="max-w-[16rem] p-3 text-xs text-zinc-600">
                    {r.reason}
                    {err && <div className="mt-1 text-red-700">{err}</div>}
                  </td>
                  <td className="p-3">
                    {o && <OrderStatusBadge status={o.status} />}
                    <div className="mt-1 text-xs text-zinc-500">{formatPrice(Number(r.total))}</div>
                  </td>
                  <td className="p-3 text-xs">
                    Ads at checkout: {o?.tracking_consent ?? 'unknown'}
                    {r.platform === 'ga4' && <div className="text-zinc-500">{o?.source === 'website' ? 'Analytics: from checkout' : 'Analytics: not recorded (manual order)'}</div>}
                  </td>
                  <td className="p-3 text-xs">{source(o)}</td>
                  <td className="p-3 text-xs">
                    {r.class === 'sent' || r.class === 'accepted'
                      ? `${received(r.platform, x?.response)}${x?.sent_at ? ` · ${dualTime(x.sent_at)}` : ''}`
                      : r.class === 'expired'
                        ? 'Expired'
                        : ['cancelled', 'not_yet', 'consent_missing', 'skipped'].includes(r.class)
                          ? '—'
                          : timeLeft(r.expires_at, now)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-sm text-zinc-600">Nothing matches these filters.</p>}
      </div>

      {data.log.length > 0 && (
        <section aria-labelledby="send-log" className="rounded-xl bg-white p-4 text-sm ring-1 ring-zinc-200">
          <h2 id="send-log" className="font-bold">
            Recent sends
          </h2>
          <ul className="mt-2 flex flex-col gap-1 text-xs">
            {data.log.map((l) => (
              <li key={l.id}>
                {dualTime(l.at)} · {l.kind} · queued {l.queued}
                {l.queued_refs.length > 0 && ` (${l.queued_refs.map((x) => x.ref).join(', ')})`}
                {Array.isArray((l.excluded as { refused?: unknown[] })?.refused) && (l.excluded as { refused: unknown[] }).refused.length > 0
                  ? ` · refused ${(l.excluded as { refused: unknown[] }).refused.length}`
                  : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

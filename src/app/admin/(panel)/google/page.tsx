import type { Metadata } from 'next'
import Link from 'next/link'
import { Chips, EmptyState, Metric, Metrics, Note, Pager, PageHeader, Panel, Pill } from '@/components/admin/kit/ui'
import { CLASS_TONE, groupOf, STATE_GROUPS, stateLabel, type ClassifiedRow, type StateGroup } from '@/lib/admin/conversions'
import { dualTime } from '@/lib/admin/workstation'
import { formatPrice } from '@/lib/format'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Google' }
export const dynamic = 'force-dynamic'

// Admin → Google (Run 28): what Google has been told about real orders, and
// which orders began with a Google click. Read only. The states are the
// database's own (admin_conversion_overview, the same as Conversions); sending
// stays on Conversions, so there is one place to press.

type Click = 'gclid' | 'gbraid' | 'wbraid'
const PER_PAGE = 25

export default async function GooglePage({ searchParams }: { searchParams: Promise<{ state?: string; page?: string }> }) {
  const { state, page } = await searchParams
  const db = await createClient()
  const [overview, clicked, everyOrder] = await Promise.all([
    db.rpc('admin_conversion_overview'),
    db
      .from('orders')
      .select('id, reference, status, created_at, total_amount, utm_source, utm_campaign, gclid, gbraid, wbraid, manual_acquisition_source')
      .eq('is_test', false)
      .or('gclid.not.is.null,gbraid.not.is.null,wbraid.not.is.null,manual_acquisition_source.eq.google')
      .order('created_at', { ascending: false })
      .limit(200),
    db.from('orders').select('id', { count: 'exact', head: true }).eq('is_test', false),
  ])
  const failed = Boolean(overview.error || clicked.error || everyOrder.error)
  const rows = (((overview.data ?? null) as unknown as { rows: ClassifiedRow[] } | null)?.rows ?? []).filter((r) => r.platform === 'ga4')
  const count = (g: StateGroup) => rows.filter((r) => groupOf(r.class) === g).length
  const active = STATE_GROUPS.some((g) => g.key === state) ? (state as StateGroup) : null
  const shown = active ? rows.filter((r) => groupOf(r.class) === active) : rows
  const last = Math.max(1, Math.ceil(shown.length / PER_PAGE))
  const at = Math.min(Math.max(1, Math.trunc(Number(page)) || 1), last)
  const pageHref = (n: number) => `/admin/google?${new URLSearchParams({ ...(active ? { state: active } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`
  const clicks = clicked.data ?? []
  const kindOf = (o: Record<Click, string | null>) => (o.gclid ? 'Click ID (gclid)' : o.gbraid ? 'App or iPhone click (gbraid)' : o.wbraid ? 'App or iPhone click (wbraid)' : 'Staff recorded Google')

  return (
    <div className="adm-stack">
      <PageHeader
        title="Google"
        intro="What Google Analytics has been told about real orders, and which orders began with a Google click."
        actions={
          <Link href="/admin/meta" className="adm-btn">
            Open Conversions to send
          </Link>
        }
      />

      {failed && (
        <Note tone="bad" role="alert">
          Some Google records could not be read just now, so the figures below may be short. Reload before relying on them.
        </Note>
      )}

      <Metrics label="Google at a glance">
        <Metric label="Sent to GA4" value={count('sent')} note="Google took the request" tone="good" href="/admin/google?state=sent" />
        <Metric label="Ready to send" value={count('ready')} note="Send them on Conversions" tone={count('ready') ? 'ready' : 'plain'} href="/admin/google?state=ready" />
        <Metric label="Needs staff" value={count('staff')} note="Verify the order first" tone={count('staff') ? 'action' : 'plain'} href="/admin/google?state=staff" />
        <Metric label="Began with a Google click" value={clicks.length} note={`Of ${everyOrder.count ?? 0} real orders`} />
      </Metrics>

      <Panel title="How to read this page">
        <ul className="m-0 grid list-disc gap-2 pl-5 text-sm text-zinc-700">
          <li>
            <strong>Sent to GA4 is not a receipt.</strong> Google answers that it took the request, never that the purchase appeared in a report. Check the GA4 property for that.
          </li>
          <li>
            <strong>A purchase goes only after staff verify the order,</strong> and only when the customer allowed statistics. An order without that permission stays here as “No consent recorded”.
          </li>
          <li>
            <strong>Google Ads imports are not connected for this shop.</strong> A Google click is kept on the order as evidence of where it came from; nothing is uploaded to Google Ads from here.
          </li>
        </ul>
      </Panel>

      <Panel title="GA4 purchases" flush>
        <div className="px-4 py-3 lg:px-5">
          <Chips
            label="Filter by state"
            items={[
              { href: '/admin/google', text: 'All', count: rows.length, on: !active },
              ...STATE_GROUPS.map((g) => ({ href: `/admin/google?state=${g.key}`, text: g.label, count: count(g.key), on: active === g.key })),
            ]}
          />
        </div>
        {shown.length === 0 ? (
          <EmptyState title={active ? 'Nothing in this state' : 'No GA4 purchases yet'} body={active ? 'Choose another filter.' : 'The first appears here when a real order is placed.'} />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table" data-cards="">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">State</th>
                  <th scope="col">Why</th>
                  <th scope="col" className="num">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.slice((at - 1) * PER_PAGE, at * PER_PAGE).map((r) => (
                  <tr key={`${r.order_id}-${r.event_name}`}>
                    <td data-lead="">
                      <Link href={`/admin/orders/${r.order_id}`} className="font-mono font-semibold underline">
                        {r.reference ?? r.order_id.slice(0, 8)}
                      </Link>
                    </td>
                    <td data-label="State">
                      <Pill tone={CLASS_TONE[r.class]}>{stateLabel(r)}</Pill>
                    </td>
                    <td data-label="Why">{r.reason || '–'}</td>
                    <td data-label="Value" className="num">
                      {r.total == null ? '–' : formatPrice(Number(r.total))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Pager page={at} last={last} href={pageHref} />

      <Panel title="Orders that began with a Google click" flush>
        {clicks.length === 0 ? (
          <EmptyState title="No Google clicks on an order yet" body="An order lands here when the customer arrived from a Google ad and allowed advertising, or when staff record Google as the source." />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table" data-cards="">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Campaign</th>
                  <th scope="col">Placed</th>
                  <th scope="col" className="num">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody>
                {clicks.map((o) => (
                  <tr key={o.id}>
                    <td data-lead="">
                      <Link href={`/admin/orders/${o.id}`} className="font-mono font-semibold underline">
                        {o.reference ?? o.id.slice(0, 8)}
                      </Link>
                    </td>
                    <td data-label="Evidence">{kindOf(o)}</td>
                    <td data-label="Campaign" className="break-all">
                      {o.utm_campaign ?? 'Not recorded'}
                    </td>
                    <td data-label="Placed">{dualTime(o.created_at)}</td>
                    <td data-label="Value" className="num">
                      {formatPrice(o.total_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}

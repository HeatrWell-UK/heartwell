import type { Metadata } from 'next'
import { loadWorkstation } from '@/lib/admin/load-workstation'
import { dualTime, filterItems, GROUP_ORDER, GROUP_TITLE, KIND_LABEL, type WorkGroup, type WorkKind } from '@/lib/admin/workstation'
import { purchaseWindowText } from '@/lib/tracking/purchase-window'
import { formatPrice } from '@/lib/format'
import { isStatus, STATUS_LABEL } from '@/lib/admin/orders'
import { Chips, EmptyState, Finder, PageHeader, Panel, type Tone } from '@/components/admin/kit/ui'
import { JobList } from '@/components/admin/kit/HomePieces'

export const metadata: Metadata = { title: 'Workstation' }
export const dynamic = 'force-dynamic'

// Admin → Workstation (Run 4): every open task, grouped and filterable, each
// opening the guarded record. Nothing is sent or verified from here. Read with
// the admin's own session; a failed read shows an error, never a silent zero.

const GROUP_TONE: Record<WorkGroup, Tone> = { urgent: 'bad', action: 'action', waiting: 'info', review: 'quiet', done: 'good' }

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

export default async function WorkstationPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  const kind = (Object.keys(KIND_LABEL) as WorkKind[]).includes(one(params.type) as WorkKind) ? one(params.type) : null
  const q = one(params.q).slice(0, 60) || null
  const { items: all, orders } = await loadWorkstation()
  const totals = new Map(orders.map((o) => [o.id, o]))
  const items = filterItems(all, kind, q)
  const counts = new Map<string, number>()
  for (const i of all) if (i.group !== 'done') counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1)

  const href = (t: string | null) => {
    const s = new URLSearchParams()
    if (t) s.set('type', t)
    if (q) s.set('q', q)
    const str = s.toString()
    return str ? `/admin/workstation?${str}` : '/admin/workstation'
  }

  return (
    <div className="adm-stack">
      <PageHeader title="Workstation" intro={<>Every open task from the last 60 days, grouped by what it needs. Each row opens the record where the real action is: Verify, Send Purchase and Hold live on the order, never here. A customer’s own Confirm is not a verified sale.</>} />
      <section className="flex flex-col gap-3" aria-label="Filters">
        <Chips
          label="Kind of job"
          items={[
            { href: href(null), text: 'All open', count: all.filter((i) => i.group !== 'done').length, on: !kind },
            ...[...counts.entries()].map(([k, n]) => ({ href: href(k), text: KIND_LABEL[k as WorkKind], count: n, on: kind === k })),
          ]}
        />
        <Finder action="/admin/workstation" q={q ?? ''} label="Search by order reference or name" placeholder="HW-100… or name" keep={{ type: kind ?? undefined }} />
      </section>

      {GROUP_ORDER.map((g) => {
        const list = items.filter((i) => i.group === g)
        if (list.length === 0) return null
        return (
          <Panel key={g} title={`${GROUP_TITLE[g]} (${list.length})`} id={`ws-${g}`} flush>
            <JobList
              jobs={list.map((i) => {
                const order = totals.get(i.href.split('/').pop() ?? '')
                return {
                  key: i.key,
                  href: i.href,
                  tone: GROUP_TONE[g],
                  tag: KIND_LABEL[i.kind],
                  title: i.title,
                  aside: order ? `${formatPrice(order.total_amount)} · ${isStatus(order.status) ? STATUS_LABEL[order.status] : order.status}` : undefined,
                  why: i.why,
                  when: `${dualTime(i.at)}${i.window ? ` · ${purchaseWindowText(i.window)}` : ''}`,
                  late: Boolean(i.window?.urgent || i.window?.expired),
                }
              })}
            />
          </Panel>
        )
      })}
      {items.length === 0 && <EmptyState title="Nothing matches" body="Clear the filter to see every task." />}
    </div>
  )
}

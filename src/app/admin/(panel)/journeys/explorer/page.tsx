import type { Metadata } from 'next'
import Link from 'next/link'
import { EmptyState, Metric, Metrics, Note, PageHeader, Panel } from '@/components/admin/kit/ui'
import { eventDetail, eventGroups, STAGES } from '@/lib/admin/journey-explorer'
import { loadJourneyEvents } from '@/lib/admin/load-journey-explorer'
import { DEVICES, pct, PERIODS, SOURCES } from '@/lib/admin/period'
import { dualTime } from '@/lib/admin/workstation'
import { JOURNEY_EVENTS, PAGE_TYPES } from '@/lib/journey/taxonomy'

export const metadata: Metadata = { title: 'Event explorer' }
export const dynamic = 'force-dynamic'

/** Rows shown in each table; the CSV carries every one. */
const TOP = 10
const words = (v: string) => v.replaceAll('_', ' ')

/** Every consented journey event behind the Journeys charts: filter, group, follow one visit, or download. */
export default async function ExplorerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const { period, filter, rows, read, limited } = await loadJourneyEvents(params)
  const visits = new Set(rows.map((r) => r.session_key)).size
  const query = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === 'string' && v ? [[k, v]] : [])))
  const forVisit = (key: string) => {
    const q = new URLSearchParams(query)
    q.set('session', key)
    return `/admin/journeys/explorer?${q}`
  }
  const select = (name: string, label: string, value: string | null, options: readonly string[]) => (
    <label className="adm-field">
      <span>{label}</span>
      <select name={name} defaultValue={value ?? ''} className="adm-input">
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {words(o)}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="adm-stack">
      <PageHeader
        title="Event explorer"
        crumbs={[{ href: '/admin/journeys', label: 'Journeys' }]}
        intro="Every step recorded for visitors who allowed statistics. Codes only: never a name, a phone number or anything typed."
        actions={
          <a href={`/admin/journeys/export?${query}`} className="adm-btn" download>
            Download CSV
          </a>
        }
      />

      <form method="get" className="adm-panel grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4 lg:p-5">
        <label className="adm-field">
          <span>Period</span>
          <select name="period" defaultValue={period.key} className="adm-input">
            {PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="adm-field">
          <span>From (custom)</span>
          <input type="date" name="from" defaultValue={typeof params.from === 'string' ? params.from : ''} className="adm-input" />
        </label>
        <label className="adm-field">
          <span>To (custom)</span>
          <input type="date" name="to" defaultValue={typeof params.to === 'string' ? params.to : ''} className="adm-input" />
        </label>
        {select('stage', 'Stage', filter.stage, STAGES)}
        {select('event', 'Event', filter.event, JOURNEY_EVENTS)}
        {select('page', 'Kind of page', filter.pageType, PAGE_TYPES)}
        {select('device', 'Device', period.device, DEVICES)}
        {select('source', 'Source', period.source, SOURCES)}
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
          <button type="submit" className="adm-btn" data-kind="primary">
            Show events
          </button>
          <Link href="/admin/journeys/explorer" className="adm-btn">
            Clear
          </Link>
        </div>
      </form>

      <Metrics label="This selection" cols={3}>
        <Metric label="Events" value={rows.length.toLocaleString('en-GB')} note={period.label} />
        <Metric label="Visits" value={visits.toLocaleString('en-GB')} note="Visits that allowed statistics, not every visitor" />
        <Metric label="Events per visit" value={visits ? (rows.length / visits).toFixed(1) : '–'} note="In this selection" />
      </Metrics>

      {limited && <Note tone="warn">Only the newest {read.toLocaleString('en-GB')} events of this period were read. Choose a shorter period before trusting the totals.</Note>}
      {filter.session && (
        <Note>
          Following one visit, {filter.session}.{' '}
          <Link href="/admin/journeys/explorer" className="font-semibold underline">
            Show every visit
          </Link>
        </Note>
      )}

      {rows.length === 0 ? (
        <EmptyState title="No events here" body="Nothing was recorded for this period and these filters. Try a longer period or clear the filters." />
      ) : (
        <>
          <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
            {eventGroups(rows)
              .filter((g) => g.buckets.length > 0)
              .map((g) => (
                <Panel key={g.title} title={g.title} flush>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th scope="col">What</th>
                          <th scope="col" className="num">
                            Events
                          </th>
                          <th scope="col" className="num">
                            Visits
                          </th>
                          <th scope="col" className="num">
                            Of visits
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.buckets.slice(0, TOP).map((b) => (
                          <tr key={b.label}>
                            <td className="break-words">{words(b.label)}</td>
                            <td className="num">{b.events}</td>
                            <td className="num">{b.visits}</td>
                            <td className="num">{pct(b.visits, visits)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {g.buckets.length > TOP && (
                    <p className="px-5 pb-4 text-sm text-zinc-600">
                      The top {TOP} of {g.buckets.length}. The CSV has them all.
                    </p>
                  )}
                </Panel>
              ))}
          </div>

          <Panel title={rows.length > 200 ? 'The latest 200 events' : 'Events, newest first'} flush>
            <div className="adm-table-wrap">
              <table className="adm-table" data-cards="">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Visit</th>
                    <th scope="col">Event</th>
                    <th scope="col">Page</th>
                    <th scope="col">Detail</th>
                    <th scope="col">Device and source</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 200).map((r, i) => (
                    <tr key={`${r.session_key}-${r.created_at}-${i}`}>
                      <td data-label="When" className="whitespace-nowrap">
                        {dualTime(r.created_at)}
                      </td>
                      <td data-label="Visit">
                        <Link href={forVisit(r.session_key)} className="font-mono underline">
                          {r.session_key}
                        </Link>
                      </td>
                      <td data-label="Event">{words(r.event)}</td>
                      <td data-label="Page" className="break-all">
                        {r.page_path ?? r.page_type ?? '–'}
                      </td>
                      <td data-label="Detail">{words(eventDetail(r)) || '–'}</td>
                      <td data-label="Device and source">
                        {r.device} · {r.source}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <p className="m-0 text-sm text-zinc-600">A visit is one browser session; the same person on another device counts again. The last event of a visit is where it was last seen, not proof of why it stopped.</p>
        </>
      )}
    </div>
  )
}

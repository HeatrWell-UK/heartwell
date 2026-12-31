// Admin → Journeys → Event explorer (Run 28): the consented journey events
// behind the charts, filtered and grouped. Pure: the page, the CSV and the
// tests share it; load-journey-explorer.ts reads the rows. Codes only, and one
// short one-way key per visit: nothing here can say who somebody is.
import { JOURNEY_EVENTS, PAGE_TYPES } from '@/lib/journey/taxonomy'

export interface EventRow {
  created_at: string
  session_key: string
  event: string
  page_type: string | null
  page_path: string | null
  step: string | null
  outcome: string | null
  error_code: string | null
  field_category: string | null
  cta_position: string | null
  option_code: string | null
  scroll_percent: number | null
  device: string
  source: string
  product: string | null
}

export const STAGES = ['browsing', 'options', 'basket', 'checkout', 'enquiry', 'order'] as const
export type Stage = (typeof STAGES)[number]

export function stageOf(event: string): Stage {
  if (event === 'place_order') return 'order'
  if (event === 'whatsapp_click' || event === 'phone_click' || event === 'callback_request') return 'enquiry'
  if (/^(checkout_|field_|validation_error|postcode_check|delivery_fee_shown|back_to_basket)/.test(event)) return 'checkout'
  if (event === 'basket_add') return 'basket'
  if (event === 'option_select' || event === 'image_interact') return 'options'
  return 'browsing'
}

export interface ExplorerFilter {
  event: string | null
  pageType: string | null
  stage: Stage | null
  session: string | null
}

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

/** Only values the shop records are accepted; anything else is ignored. */
export function explorerFilter(p: Params): ExplorerFilter {
  const event = one(p.event)
  const pageType = one(p.page)
  const stage = one(p.stage)
  const session = one(p.session)
  return {
    event: (JOURNEY_EVENTS as readonly string[]).includes(event) ? event : null,
    pageType: (PAGE_TYPES as readonly string[]).includes(pageType) ? pageType : null,
    stage: (STAGES as readonly string[]).includes(stage) ? (stage as Stage) : null,
    session: /^[A-Za-z0-9]{4,40}$/.test(session) ? session : null,
  }
}

export function filterEvents(rows: EventRow[], f: ExplorerFilter, device: string | null, source: string | null): EventRow[] {
  return rows.filter(
    (r) =>
      (!f.pageType || r.page_type === f.pageType) &&
      (!f.stage || stageOf(r.event) === f.stage) &&
      (!f.session || r.session_key === f.session) &&
      (!device || r.device === device) &&
      (!source || r.source === source),
  )
}

export interface Bucket {
  label: string
  events: number
  visits: number
}

/** Events and distinct visits per label, busiest first. */
export function groupEvents(rows: EventRow[], label: (r: EventRow) => string | null, most = 20): Bucket[] {
  const groups = new Map<string, { events: number; visits: Set<string> }>()
  for (const r of rows) {
    const key = label(r)
    if (!key) continue
    const g = groups.get(key) ?? { events: 0, visits: new Set<string>() }
    g.events += 1
    g.visits.add(r.session_key)
    groups.set(key, g)
  }
  return [...groups]
    .map(([key, g]) => ({ label: key, events: g.events, visits: g.visits.size }))
    .sort((a, b) => b.events - a.events || a.label.localeCompare(b.label))
    .slice(0, most)
}

const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ')

export function eventGroups(rows: EventRow[]): { title: string; buckets: Bucket[] }[] {
  const inStage = (s: Stage) => (r: EventRow) => stageOf(r.event) === s
  return [
    { title: 'Events', buckets: groupEvents(rows, (r) => r.event) },
    { title: 'Products looked at', buckets: groupEvents(rows, (r) => r.product) },
    { title: 'Buttons pressed', buckets: groupEvents(rows, (r) => (r.cta_position ? join(r.cta_position, r.event) : null)) },
    { title: 'Options chosen', buckets: groupEvents(rows.filter(inStage('options')), (r) => join(r.event, r.option_code)) },
    { title: 'Checkout steps', buckets: groupEvents(rows.filter(inStage('checkout')), (r) => join(r.event, r.step ?? r.outcome)) },
    { title: 'Fields that failed a check', buckets: groupEvents(rows.filter((r) => r.event === 'validation_error'), (r) => join(r.field_category, r.error_code)) },
    { title: 'WhatsApp and phone', buckets: groupEvents(rows.filter(inStage('enquiry')), (r) => join(r.event, r.page_type)) },
    { title: 'How far down the page', buckets: groupEvents(rows.filter((r) => r.scroll_percent != null), (r) => join(r.page_type, `${r.scroll_percent}%`)) },
    { title: 'Devices', buckets: groupEvents(rows, (r) => r.device) },
    { title: 'Sources', buckets: groupEvents(rows, (r) => r.source) },
  ]
}

export const eventDetail = (r: EventRow) => join(r.product, r.option_code, r.step, r.outcome, r.field_category, r.error_code, r.cta_position, r.scroll_percent != null ? `${r.scroll_percent}%` : null)

/**
 * The instant one microsecond after a database timestamp. The reader asks for
 * events before this, so events that share the last page's oldest time (they
 * are saved in batches) are read again whole, never skipped.
 */
export function justAfter(ts: string): string {
  const m = /^(.*?:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d(?::?\d\d)?)$/.exec(ts.replace(' ', 'T'))
  if (!m) return ts
  const micros = Number((m[2] ?? '').padEnd(6, '0'))
  const zone = m[3] === 'Z' ? 'Z' : m[3]!.length === 3 ? `${m[3]}:00` : m[3]!
  if (micros < 999_999) return `${m[1]}.${String(micros + 1).padStart(6, '0')}${zone}`
  return new Date(Math.floor(Date.parse(`${m[1]}${zone}`) / 1000) * 1000 + 1000).toISOString()
}

const cell = (v: unknown) => `"${String(v ?? '').replace(/^(?=[=+@\t\r-])/, "'").replace(/"/g, '""')}"`
const COLUMNS = ['created_at', 'session_key', 'event', 'page_type', 'page_path', 'product', 'option_code', 'step', 'outcome', 'field_category', 'error_code', 'cta_position', 'scroll_percent', 'device', 'source'] as const

export function eventsCsv(rows: EventRow[]): string {
  return `\uFEFF${[COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(','))].join('\r\n')}`
}

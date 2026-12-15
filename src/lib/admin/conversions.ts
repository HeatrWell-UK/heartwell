// Run 19 / 19B: the conversion console's pure side. The database keeps a
// ledger of every event each real order should have (private.conversion_classify)
// and queues only the exact ids staff approve (admin_send_selected). This file
// only groups and words what it returns, so the page and the tests agree.
// Nothing here decides eligibility.

export type ConversionClass =
  | 'eligible'
  | 'accepted'
  | 'sent'
  | 'needs_verification'
  | 'missing_queue'
  | 'on_hold'
  | 'consent_missing'
  | 'expired'
  | 'failed'
  | 'in_progress'
  | 'not_yet'
  | 'cancelled'
  | 'skipped'

export type SendKind = 'purchase' | 'delivered' | 'ga4' | 'all'

/** At most this many events per confirmation; the oldest-expiring go first. */
export const BATCH_CAP = 25

export interface ClassifiedRow {
  outbox_id: string | null
  order_id: string
  reference: string | null
  platform: 'meta' | 'ga4' | string
  event_name: string
  row_status: string
  class: ConversionClass
  reason: string
  expires_at: string | null
  total: number | string | null
}

export interface DispatchLog {
  id: number
  at: string
  kind: SendKind
  queued: number
  queued_refs: { ref: string; event: string }[]
  excluded: Record<string, unknown>
}

export interface SelectedResult {
  queued: { id: string; ref: string; event: string }[]
  refused: { id: string; ref?: string; event?: string; reason: string }[]
  remaining: number
  requested: number
}

export const CLASS_LABEL: Record<ConversionClass, string> = {
  eligible: 'Ready to send',
  accepted: 'Accepted by Meta',
  sent: 'Sent (no receipt)',
  needs_verification: 'Needs staff verification',
  missing_queue: 'Missing from the queue',
  on_hold: 'Order on hold',
  consent_missing: 'No consent recorded',
  expired: 'Too old (expired)',
  failed: 'Failed, retrying',
  in_progress: 'Queued, not accepted yet',
  not_yet: 'Not applicable yet',
  cancelled: 'Order cancelled',
  skipped: 'Closed',
}

/** Filters shown on the page, in order. */
export const CLASS_FILTERS: ConversionClass[] = [
  'eligible',
  'needs_verification',
  'missing_queue',
  'in_progress',
  'failed',
  'accepted',
  'sent',
  'on_hold',
  'consent_missing',
  'expired',
  'not_yet',
  'cancelled',
  'skipped',
]

/** Classes that count as settled; they never appear under "Not included". */
const SETTLED: ConversionClass[] = ['eligible', 'accepted', 'sent', 'skipped', 'cancelled', 'not_yet']

export const KIND_LABEL: Record<SendKind, string> = {
  purchase: 'Purchases (Meta)',
  delivered: 'Deliveries (Meta)',
  ga4: 'Purchases (GA4)',
  all: 'All eligible',
}

export function matchesKind(r: Pick<ClassifiedRow, 'platform' | 'event_name'>, kind: SendKind): boolean {
  if (kind === 'all') return true
  if (kind === 'purchase') return r.platform === 'meta' && r.event_name === 'Purchase'
  if (kind === 'delivered') return r.platform === 'meta' && r.event_name === 'OrderDelivered'
  return r.platform === 'ga4'
}

/**
 * The batch one confirmation would cover: at most BATCH_CAP eligible events,
 * oldest-expiring first. Only these exact ids are sent to the server, which
 * re-checks each one and never adds others.
 */
export function previewFor(rows: ClassifiedRow[], kind: SendKind) {
  const scoped = rows.filter((r) => matchesKind(r, kind))
  const all = scoped
    .filter((r) => r.class === 'eligible' && r.outbox_id)
    .sort((a, b) => (a.expires_at ?? '').localeCompare(b.expires_at ?? ''))
  const excluded: Partial<Record<ConversionClass, number>> = {}
  for (const r of scoped) {
    if (SETTLED.includes(r.class)) continue
    excluded[r.class] = (excluded[r.class] ?? 0) + 1
  }
  return { batch: all.slice(0, BATCH_CAP), later: Math.max(0, all.length - BATCH_CAP), excluded }
}

/** Staff can still act on these: verify the order before the window closes. */
export function verificationDue(rows: ClassifiedRow[], now = new Date()) {
  return rows
    .filter((r) => r.class === 'needs_verification' && r.expires_at && Date.parse(r.expires_at) > now.getTime())
    .sort((a, b) => (a.expires_at ?? '').localeCompare(b.expires_at ?? ''))
}

export function timeLeft(expiresAt: string | null, now = new Date()): string {
  if (!expiresAt) return '—'
  const ms = Date.parse(expiresAt) - now.getTime()
  if (!Number.isFinite(ms)) return '—'
  if (ms <= 0) return 'expired'
  const h = Math.floor(ms / 3_600_000)
  if (h < 48) return `${h} ${h === 1 ? 'hour' : 'hours'} left`
  return `${Math.floor(h / 24)} days left`
}

/**
 * One line for the receipt after a press. Queued is not accepted: the sender
 * reports Meta's receipt (events_received) in the table afterwards.
 */
export function receiptLine(r: SelectedResult): string {
  const n = r.queued.length
  const head = n === 0 ? 'Nothing was queued.' : `${n} ${n === 1 ? 'event' : 'events'} queued (not accepted yet): the sender takes them within a minute.`
  const refused = r.refused.length ? ` ${r.refused.length} refused on re-check.` : ''
  const more = r.remaining > 0 ? ` ${r.remaining} more ready: review and confirm the next batch.` : ''
  return `${head}${refused}${more}`
}

// ---------------------------------------------------------------------------
// Run 25: the order-centred view. One real order is one row; each platform
// event (Meta Purchase, GA4 purchase, Meta OrderDelivered) is its own cell with
// its own state, reason and deadline. Pure: the page and the tests share it.
// Nothing here decides eligibility: the database's classification does.

export type Signal = 'meta_purchase' | 'ga4_purchase' | 'meta_delivered'
export const SIGNALS: Signal[] = ['meta_purchase', 'ga4_purchase', 'meta_delivered']

export const SIGNAL_LABEL: Record<Signal, string> = {
  meta_purchase: 'Meta Purchase',
  ga4_purchase: 'GA4 Purchase',
  meta_delivered: 'Meta Delivery',
}

export function signalOf(r: Pick<ClassifiedRow, 'platform' | 'event_name'>): Signal | null {
  if (r.platform === 'ga4') return 'ga4_purchase'
  if (r.platform === 'meta' && r.event_name === 'Purchase') return 'meta_purchase'
  if (r.platform === 'meta' && r.event_name === 'OrderDelivered') return 'meta_delivered'
  return null
}

/** Simple groups for the filters; every class belongs to exactly one. */
export type StateGroup = 'ready' | 'staff' | 'queued' | 'sent' | 'failed' | 'blocked' | 'not_yet'
export const STATE_GROUPS: { key: StateGroup; label: string; classes: ConversionClass[] }[] = [
  { key: 'ready', label: 'Ready to send', classes: ['eligible'] },
  { key: 'staff', label: 'Needs staff action', classes: ['needs_verification', 'missing_queue'] },
  { key: 'queued', label: 'Queued', classes: ['in_progress'] },
  { key: 'sent', label: 'Accepted / sent', classes: ['accepted', 'sent'] },
  { key: 'failed', label: 'Failed (retrying)', classes: ['failed'] },
  { key: 'blocked', label: 'Can’t be sent', classes: ['consent_missing', 'expired', 'cancelled', 'on_hold', 'skipped'] },
  { key: 'not_yet', label: 'Not due yet', classes: ['not_yet'] },
]
export const groupOf = (c: ConversionClass): StateGroup => STATE_GROUPS.find((g) => g.classes.includes(c))?.key ?? 'blocked'

export type Tone = 'good' | 'ready' | 'action' | 'bad' | 'quiet'
export const CLASS_TONE: Record<ConversionClass, Tone> = {
  eligible: 'ready',
  accepted: 'good',
  sent: 'good',
  needs_verification: 'action',
  missing_queue: 'action',
  on_hold: 'quiet',
  consent_missing: 'quiet',
  expired: 'quiet',
  failed: 'bad',
  in_progress: 'ready',
  not_yet: 'quiet',
  cancelled: 'quiet',
  skipped: 'quiet',
}

/** Platform-aware short state (Run 25: "Accepted by Meta" never appears on a GA4 cell). */
export function stateLabel(r: Pick<ClassifiedRow, 'platform' | 'class'>): string {
  if (r.platform === 'ga4' && r.class === 'sent') return 'Sent to GA4'
  return CLASS_LABEL[r.class] ?? r.class
}

export interface Explanation {
  missing: string
  why: string
  /** Can staff resolve it themselves? */
  staffCan: boolean
  action: string | null
}

/** What each blocked state means for this platform, in plain words. */
export function explain(r: Pick<ClassifiedRow, 'platform' | 'event_name' | 'class' | 'reason'>): Explanation | null {
  const meta = r.platform === 'meta'
  const name = meta ? 'Meta' : 'Google Analytics'
  switch (r.class) {
    case 'needs_verification':
      return {
        missing: 'Staff verification of the order',
        why: 'A Purchase is only sent for an order staff have confirmed with the customer (a call or a WhatsApp conversation). A customer pressing Confirm on their own link isn’t enough on its own.',
        staffCan: true,
        action: 'Speak to the customer. If the order is right, open it and press “Verify: I’ve spoken to the customer”. Never verify an order you haven’t checked.',
      }
    case 'missing_queue':
      return {
        missing: 'A queue row',
        why: 'The order qualifies but its event was never queued, so it can’t be sent.',
        staffCan: true,
        action: 'Press “Queue (held, original ID)”. It is queued held, with its original event ID, for you to review.',
      }
    case 'consent_missing':
      return {
        missing: meta ? 'Advertising consent' : 'Analytics consent',
        why: `${r.reason}. ${name} only gets events from customers who allowed it.`,
        staffCan: false,
        action: null,
      }
    case 'expired':
      return {
        missing: 'Time',
        why: `${r.reason}. Events aren’t re-dated or sent late.`,
        staffCan: false,
        action: null,
      }
    case 'on_hold':
      return { missing: 'A confirmed order', why: 'The order is on hold, so nothing is sent.', staffCan: true, action: 'Release the hold on the order once the customer is sure.' }
    case 'failed':
      return { missing: 'A successful send', why: `${r.reason}.`, staffCan: false, action: 'It retries on its own. If it keeps failing, check Status.' }
    case 'cancelled':
      return { missing: 'A live order', why: 'The order was cancelled.', staffCan: false, action: null }
    default:
      return null
  }
}

export interface OrderSignals {
  order_id: string
  reference: string | null
  total: number
  cells: Partial<Record<Signal, ClassifiedRow>>
  /** The most urgent thing about this order, for sorting and filtering. */
  groups: StateGroup[]
  /** The soonest deadline among events staff can still act on. */
  nextDeadline: string | null
}

const OPEN: ConversionClass[] = ['eligible', 'needs_verification', 'missing_queue', 'failed', 'in_progress']

export function byOrder(rows: ClassifiedRow[]): OrderSignals[] {
  const map = new Map<string, OrderSignals>()
  for (const r of rows) {
    const s = signalOf(r)
    if (!s) continue
    let o = map.get(r.order_id)
    if (!o) {
      o = { order_id: r.order_id, reference: r.reference, total: Number(r.total ?? 0), cells: {}, groups: [], nextDeadline: null }
      map.set(r.order_id, o)
    }
    o.cells[s] = r
    const g = groupOf(r.class)
    if (!o.groups.includes(g)) o.groups.push(g)
    if (OPEN.includes(r.class) && r.expires_at && (!o.nextDeadline || r.expires_at < o.nextDeadline)) o.nextDeadline = r.expires_at
  }
  const rank = (o: OrderSignals) => (o.groups.includes('staff') ? 0 : o.groups.includes('ready') ? 1 : o.groups.includes('failed') ? 2 : o.groups.includes('queued') ? 3 : 4)
  return [...map.values()].sort((a, b) => rank(a) - rank(b) || (a.nextDeadline ?? '9').localeCompare(b.nextDeadline ?? '9') || (b.reference ?? '').localeCompare(a.reference ?? ''))
}

/** The five figures at the top. Events and orders are counted separately and labelled so. */
export function summary(rows: ClassifiedRow[]) {
  const ready = (s: Signal) => rows.filter((r) => signalOf(r) === s && r.class === 'eligible').length
  return {
    metaPurchaseReady: ready('meta_purchase'),
    metaDeliveryReady: ready('meta_delivered'),
    ga4Ready: ready('ga4_purchase'),
    ordersNeedingStaff: new Set(rows.filter((r) => groupOf(r.class) === 'staff').map((r) => r.order_id)).size,
    failedEvents: rows.filter((r) => r.class === 'failed').length,
  }
}

/** Orders staff can still verify in time: one entry per order, each platform's deadline labelled. */
export function verificationDueByOrder(rows: ClassifiedRow[], now = new Date()) {
  const due = verificationDue(rows, now)
  const map = new Map<string, { order_id: string; reference: string | null; total: number; deadlines: { signal: Signal; expires_at: string }[] }>()
  for (const r of due) {
    const s = signalOf(r)
    if (!s || !r.expires_at) continue
    const o = map.get(r.order_id) ?? { order_id: r.order_id, reference: r.reference, total: Number(r.total ?? 0), deadlines: [] }
    o.deadlines.push({ signal: s, expires_at: r.expires_at })
    map.set(r.order_id, o)
  }
  return [...map.values()].sort((a, b) => a.deadlines[0]!.expires_at.localeCompare(b.deadlines[0]!.expires_at))
}

/** Deadlines read in UK time, so staff never have to convert from UTC. */
export function deadlineText(expiresAt: string | null, now = new Date()): string {
  if (!expiresAt) return '—'
  const t = new Date(expiresAt)
  if (!Number.isFinite(t.getTime())) return '—'
  const uk = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(t)
  return `${uk} UK (${timeLeft(expiresAt, now)})`
}

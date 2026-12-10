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

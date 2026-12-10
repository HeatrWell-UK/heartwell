// Run 19: the conversion console's pure side. The database classifies every
// conversion (private.conversion_classify) and staff press "Send eligible"
// (admin_send_eligible); this file only groups and words what it returns, so
// the page and the tests agree. Nothing here decides eligibility.

export type ConversionClass =
  | 'eligible'
  | 'sent'
  | 'needs_verification'
  | 'on_hold'
  | 'consent_missing'
  | 'expired'
  | 'failed'
  | 'in_progress'
  | 'not_ready'
  | 'skipped'

export type SendKind = 'purchase' | 'delivered' | 'ga4' | 'all'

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
  excluded: Record<string, number>
}

export interface SendResult {
  queued: { ref: string; event: string }[]
  excluded: Record<string, number>
  still_eligible: number
}

export const CLASS_LABEL: Record<ConversionClass, string> = {
  eligible: 'Ready to send',
  sent: 'Sent',
  needs_verification: 'Needs staff verification',
  on_hold: 'Order on hold',
  consent_missing: 'No consent recorded',
  expired: 'Too old (expired)',
  failed: 'Failed, retrying',
  in_progress: 'Sending now',
  not_ready: 'Not ready yet',
  skipped: 'Closed',
}

/** Filters shown on the page, in order. */
export const CLASS_FILTERS: ConversionClass[] = ['eligible', 'needs_verification', 'sent', 'on_hold', 'consent_missing', 'expired', 'failed', 'in_progress', 'skipped']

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

/** What one press of a kind would queue now (the server checks each row again under a lock). */
export function previewFor(rows: ClassifiedRow[], kind: SendKind) {
  const scoped = rows.filter((r) => matchesKind(r, kind))
  const eligible = scoped
    .filter((r) => r.class === 'eligible' && r.outbox_id)
    .sort((a, b) => (a.expires_at ?? '').localeCompare(b.expires_at ?? ''))
  const excluded: Partial<Record<ConversionClass, number>> = {}
  for (const r of scoped) {
    if (r.class === 'eligible' || r.class === 'sent' || r.class === 'skipped') continue
    excluded[r.class] = (excluded[r.class] ?? 0) + 1
  }
  return { eligible, excluded }
}

/** Staff can still act on these: verify the order before Meta's 7 days run out. */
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

/** One line for the receipt after a press. */
export function receiptLine(r: SendResult): string {
  const n = r.queued.length
  const head = n === 0 ? 'Nothing was ready to send.' : `${n} ${n === 1 ? 'event' : 'events'} queued: the sender takes them within a minute.`
  const left = Object.entries(r.excluded)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${CLASS_LABEL[k as ConversionClass] ?? k} ${v}`)
    .join(', ')
  const more = r.still_eligible > 0 ? ` ${r.still_eligible} more ready: press again.` : ''
  return `${head}${left ? ` Not included: ${left}.` : ''}${more}`
}

import { describe, expect, it } from 'vitest'
import { BATCH_CAP, CLASS_FILTERS, CLASS_LABEL, matchesKind, previewFor, receiptLine, timeLeft, verificationDue, type ClassifiedRow } from '@/lib/admin/conversions'
import { metaAccepted } from '@/lib/tracking/meta-accept'

const NOW = new Date('2026-12-10T12:00:00Z')
const row = (over: Partial<ClassifiedRow>): ClassifiedRow => ({
  outbox_id: 'o1',
  order_id: 'a',
  reference: 'HW-1',
  platform: 'meta',
  event_name: 'Purchase',
  row_status: 'held',
  class: 'eligible',
  reason: 'ready',
  expires_at: '2026-12-12T12:00:00Z',
  total: 599,
  ...over,
})

describe('Run 19 conversion console', () => {
  it('scopes each kind to its own events', () => {
    expect(matchesKind(row({}), 'purchase')).toBe(true)
    expect(matchesKind(row({}), 'delivered')).toBe(false)
    expect(matchesKind(row({ event_name: 'OrderDelivered' }), 'delivered')).toBe(true)
    expect(matchesKind(row({ platform: 'ga4', event_name: 'purchase' }), 'ga4')).toBe(true)
    expect(matchesKind(row({ platform: 'ga4', event_name: 'purchase' }), 'purchase')).toBe(false)
    expect(matchesKind(row({ platform: 'ga4' }), 'all')).toBe(true)
  })

  it('previews only eligible queued rows, soonest deadline first, and counts the rest by reason', () => {
    const rows = [
      row({ reference: 'HW-2', expires_at: '2026-12-13T00:00:00Z' }),
      row({ reference: 'HW-1', outbox_id: 'o2', expires_at: '2026-12-11T00:00:00Z' }),
      row({ reference: 'HW-3', class: 'consent_missing' }),
      row({ reference: 'HW-4', class: 'needs_verification', outbox_id: null, row_status: 'none' }),
      row({ reference: 'HW-5', class: 'sent' }),
      row({ reference: 'HW-6', class: 'skipped' }),
      row({ reference: 'HW-7', class: 'eligible', platform: 'ga4', event_name: 'purchase' }),
      // An "eligible" row with no outbox id can never be sent by a press.
      row({ reference: 'HW-8', outbox_id: null }),
    ]
    const p = previewFor(rows, 'purchase')
    expect(p.batch.map((r) => r.reference)).toEqual(['HW-1', 'HW-2'])
    expect(p.later).toBe(0)
    expect(p.excluded).toEqual({ consent_missing: 1, needs_verification: 1 })
    expect(previewFor(rows, 'ga4').batch.map((r) => r.reference)).toEqual(['HW-7'])
    expect(previewFor(rows, 'delivered').batch).toEqual([])
  })

  it('lists orders to verify while their window is still open', () => {
    const rows = [
      row({ reference: 'HW-9', class: 'needs_verification', expires_at: '2026-12-11T00:00:00Z' }),
      row({ reference: 'HW-8', class: 'needs_verification', expires_at: '2026-12-10T13:00:00Z' }),
      row({ reference: 'HW-7', class: 'needs_verification', expires_at: '2026-12-10T11:00:00Z' }),
      row({ reference: 'HW-6', class: 'expired', expires_at: '2026-12-10T11:00:00Z' }),
    ]
    expect(verificationDue(rows, NOW).map((r) => r.reference)).toEqual(['HW-8', 'HW-9'])
  })

  it('words time left plainly', () => {
    expect(timeLeft('2026-12-10T11:00:00Z', NOW)).toBe('expired')
    expect(timeLeft('2026-12-10T13:00:00Z', NOW)).toBe('1 hour left')
    expect(timeLeft('2026-12-11T12:00:00Z', NOW)).toBe('24 hours left')
    expect(timeLeft('2026-12-15T12:00:00Z', NOW)).toBe('5 days left')
    expect(timeLeft(null, NOW)).toBe('—')
  })

  it('reports queued (not accepted), refused and the next batch', () => {
    expect(receiptLine({ queued: [], refused: [], remaining: 0, requested: 1 })).toBe('Nothing was queued.')
    expect(
      receiptLine({ queued: [{ id: 'o1', ref: 'HW-1', event: 'meta:Purchase' }], refused: [{ id: 'o2', reason: 'order cancelled' }], remaining: 2, requested: 2 }),
    ).toBe('1 event queued (not accepted yet): the sender takes them within a minute. 1 refused on re-check. 2 more ready: review and confirm the next batch.')
  })
})

describe('Run 19B ledger and exact batches', () => {
  it('caps a batch at 25, oldest-expiring first, and says how many wait', () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      row({ reference: `HW-${100 + i}`, outbox_id: `o${i}`, expires_at: new Date(Date.UTC(2026, 11, 11, 0, 30 - i)).toISOString() }),
    )
    const p = previewFor(rows, 'purchase')
    expect(BATCH_CAP).toBe(25)
    expect(p.batch).toHaveLength(25)
    expect(p.later).toBe(5)
    expect(p.batch[0]!.reference).toBe('HW-129')
    expect(new Set(p.batch.map((b) => b.outbox_id)).size).toBe(25)
  })

  it('never lists settled ledger classes as left out, but does list the missing and the stuck', () => {
    const rows = [
      row({ class: 'accepted' }),
      row({ class: 'cancelled' }),
      row({ class: 'not_yet' }),
      row({ class: 'missing_queue', outbox_id: null }),
      row({ class: 'in_progress' }),
      row({ class: 'expired' }),
    ]
    expect(previewFor(rows, 'purchase').excluded).toEqual({ missing_queue: 1, in_progress: 1, expired: 1 })
  })

  it('labels every class and offers a filter for each', () => {
    for (const c of CLASS_FILTERS) expect(CLASS_LABEL[c]).toBeTruthy()
    expect(CLASS_LABEL.in_progress).toMatch(/not accepted/)
    expect(CLASS_LABEL.accepted).toMatch(/Meta/)
  })

  it('treats a Meta reply as accepted only when events_received covers what was sent', () => {
    expect(metaAccepted({ events_received: 1, fbtrace_id: 'x' }, 1)).toBe(true)
    expect(metaAccepted({ events_received: 0 }, 1)).toBe(false)
    expect(metaAccepted({ events_received: 1 }, 2)).toBe(false)
    expect(metaAccepted({ fbtrace_id: 'x' }, 1)).toBe(false)
    expect(metaAccepted(null, 1)).toBe(false)
    expect(metaAccepted([], 1)).toBe(false)
    expect(metaAccepted({ events_received: 1 }, 0)).toBe(false)
  })
})

describe('Run 19 cookie question layout', async () => {
  const { consentLayout } = await import('@/components/tracking/ConsentBanner')
  it('centres the question on browsing pages and keeps the slim bar where buying or reading the policy', () => {
    for (const p of ['/', '/products/oakland-scattered-back-5-seater-corner', '/ranges/oakland', '/sofas', '/christmas']) expect(consentLayout(p)).toBe('modal')
    for (const p of ['/basket', '/checkout', '/checkout/', '/cookies', '/privacy']) expect(consentLayout(p)).toBe('bar')
    expect(consentLayout('/basketball')).toBe('modal')
  })
})

import { describe, expect, it } from 'vitest'
import { matchesKind, previewFor, receiptLine, timeLeft, verificationDue, type ClassifiedRow } from '@/lib/admin/conversions'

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
    expect(p.eligible.map((r) => r.reference)).toEqual(['HW-1', 'HW-2'])
    expect(p.excluded).toEqual({ consent_missing: 1, needs_verification: 1 })
    expect(previewFor(rows, 'ga4').eligible.map((r) => r.reference)).toEqual(['HW-7'])
    expect(previewFor(rows, 'delivered').eligible).toEqual([])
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

  it('reports what the server queued, what it left out, and whether to press again', () => {
    expect(receiptLine({ queued: [], excluded: {}, still_eligible: 0 })).toBe('Nothing was ready to send.')
    expect(receiptLine({ queued: [{ ref: 'HW-1', event: 'meta:Purchase' }], excluded: { consent_missing: 3, expired: 0 }, still_eligible: 2 })).toBe(
      '1 event queued: the sender takes them within a minute. Not included: No consent recorded 3. 2 more ready: press again.',
    )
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

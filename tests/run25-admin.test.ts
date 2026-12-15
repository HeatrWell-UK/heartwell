// Run 25: the order-centred conversion console and Meta/GA4 independence. Stub transports only.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  byOrder,
  CLASS_FILTERS,
  deadlineText,
  explain,
  groupOf,
  signalOf,
  STATE_GROUPS,
  stateLabel,
  summary,
  verificationDueByOrder,
  type ClassifiedRow,
} from '@/lib/admin/conversions'
import { buildConversion, processConversion, type ConsentRecheck, type OutboxRow, type Sender } from '@/lib/tracking/conversions'

const NOW = new Date('2026-12-15T15:00:00Z')
const row = (over: Partial<ClassifiedRow>): ClassifiedRow => ({
  outbox_id: null,
  order_id: 'o182',
  reference: 'HW-100182',
  platform: 'meta',
  event_name: 'Purchase',
  row_status: 'none',
  class: 'needs_verification',
  reason: 'needs staff verification',
  expires_at: '2026-12-20T14:03:13Z',
  total: 569,
  ...over,
})
// HW-100182 exactly as production classifies it (15 Dec 2026).
const HW182 = [row({}), row({ platform: 'ga4', event_name: 'purchase', expires_at: '2026-12-16T13:04:13Z' })]

describe('Run 25: one order, one row, each platform labelled', () => {
  it('HW-100182 becomes ONE order with distinct Meta and GA4 cells and their own deadlines', () => {
    const orders = byOrder(HW182)
    expect(orders).toHaveLength(1)
    const o = orders[0]!
    expect(o.reference).toBe('HW-100182')
    expect(o.cells.meta_purchase?.expires_at).toBe('2026-12-20T14:03:13Z')
    expect(o.cells.ga4_purchase?.expires_at).toBe('2026-12-16T13:04:13Z')
    expect(o.cells.meta_delivered).toBeUndefined()
    expect(o.groups).toEqual(['staff'])
    // The order's next deadline is the earlier one (GA4).
    expect(o.nextDeadline).toBe('2026-12-16T13:04:13Z')
  })

  it('the verify-due list names the order once, with each platform’s deadline', () => {
    const due = verificationDueByOrder(HW182, NOW)
    expect(due).toHaveLength(1)
    expect(due[0]!.deadlines.map((d) => d.signal)).toEqual(['ga4_purchase', 'meta_purchase'])
    // After the GA4 deadline only Meta is still due.
    const later = verificationDueByOrder(HW182, new Date('2026-12-17T00:00:00Z'))
    expect(later[0]!.deadlines.map((d) => d.signal)).toEqual(['meta_purchase'])
  })

  it('summary counts events and unique orders separately', () => {
    const rows = [
      ...HW182,
      row({ order_id: 'b', reference: 'HW-2', class: 'eligible', outbox_id: 'x1' }),
      row({ order_id: 'b', reference: 'HW-2', platform: 'ga4', event_name: 'purchase', class: 'eligible', outbox_id: 'x2' }),
      row({ order_id: 'c', reference: 'HW-3', event_name: 'OrderDelivered', class: 'eligible', outbox_id: 'x3' }),
      row({ order_id: 'd', reference: 'HW-4', class: 'failed', outbox_id: 'x4' }),
    ]
    expect(summary(rows)).toEqual({ metaPurchaseReady: 1, metaDeliveryReady: 1, ga4Ready: 1, ordersNeedingStaff: 1, failedEvents: 1 })
    expect(summary(HW182).ordersNeedingStaff).toBe(1) // two events, one order
  })

  it('orders needing staff come first, then ready, sorted by soonest deadline', () => {
    const rows = [row({ order_id: 'r', reference: 'HW-9', class: 'eligible', outbox_id: 'x' }), ...HW182, row({ order_id: 's', reference: 'HW-8', class: 'accepted' })]
    expect(byOrder(rows).map((o) => o.reference)).toEqual(['HW-100182', 'HW-9', 'HW-8'])
  })

  it('every class belongs to exactly one filter group', () => {
    for (const c of CLASS_FILTERS) expect(STATE_GROUPS.filter((g) => g.classes.includes(c))).toHaveLength(1)
    expect(groupOf('accepted')).toBe('sent')
    expect(groupOf('in_progress')).toBe('queued')
  })

  it('platforms are named on every event; GA4 is never “accepted by Meta”', () => {
    expect(signalOf({ platform: 'ga4', event_name: 'purchase' })).toBe('ga4_purchase')
    expect(signalOf({ platform: 'meta', event_name: 'OrderDelivered' })).toBe('meta_delivered')
    expect(stateLabel({ platform: 'ga4', class: 'sent' })).toBe('Sent to GA4')
    expect(stateLabel({ platform: 'meta', class: 'accepted' })).toBe('Accepted by Meta')
  })

  it('blocked events say what is missing, why, whether staff can fix it, and how', () => {
    const v = explain(HW182[0]!)!
    expect(v.staffCan).toBe(true)
    expect(v.action).toMatch(/Verify: I’ve spoken to the customer/)
    expect(v.action).toMatch(/Never verify an order you haven’t checked/)
    const c = explain(row({ class: 'consent_missing', reason: 'advertising consent denied at checkout' }))!
    expect(c.missing).toBe('Advertising consent')
    expect(c.staffCan).toBe(false)
    expect(explain(row({ platform: 'ga4', event_name: 'purchase', class: 'consent_missing', reason: 'x' }))!.missing).toBe('Analytics consent')
    expect(explain(row({ class: 'accepted' }))).toBeNull()
  })

  it('deadlines read in UK time with the time left', () => {
    expect(deadlineText('2026-12-16T13:04:13Z', NOW)).toBe('Wed 16 Dec, 13:04 UK (22 hours left)')
    expect(deadlineText(null, NOW)).toBe('—')
  })
})

// ---------------------------------------------------------------------------
type O = NonNullable<OutboxRow['order']>
const order = (ads: string, analytics: string): O => ({
  is_test: false,
  status: 'confirmed',
  source: 'website',
  created_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  confirmed_at: new Date(Date.now() - 3600_000).toISOString(),
  delivered_at: null,
  total_amount: 569,
  customer_email: 'test@example.co.uk',
  customer_phone: '07700 900123',
  customer_name: 'Test Shopper',
  postcode: 'LS6 2AB',
  tracking_consent: ads,
  ads_consent: ads,
  analytics_consent: analytics,
  customer_ip: '1.2.3.4',
  customer_user_agent: 'UA',
  meta_fbp: null,
  meta_fbc: null,
  visitor_id: ads === 'granted' ? 'visitor-1' : null,
  ga_client_id: analytics === 'granted' ? '1.2' : null,
  items: [{ variant_id: 'v1', quantity: 1, unit_price: 569, title: 'Oakland', option: 'Tan' }],
})
const meta = (o: O): OutboxRow => ({ id: 'm', platform: 'meta', event_name: 'Purchase', event_id: 'pe-1', attempts: 0, order: o })
const ga4 = (o: O): OutboxRow => ({ id: 'g', platform: 'ga4', event_name: 'purchase', event_id: 'pe-1', attempts: 0, order: o })

describe('Run 25: Meta and GA4 are independent, in every consent combination', () => {
  const combos: [string, string][] = [
    ['granted', 'granted'],
    ['granted', 'denied'],
    ['denied', 'granted'],
    ['denied', 'denied'],
  ]
  it.each(combos)('ads %s / analytics %s: each platform follows only its own consent', (ads, analytics) => {
    const o = order(ads, analytics)
    const m = buildConversion(meta(o), 'x')
    const g = buildConversion(ga4(o), 'x')
    expect('skip' in m).toBe(ads !== 'granted')
    expect('skip' in g).toBe(analytics !== 'granted')
    // GA4 never needs a Meta receipt, event or visitor id; the shared transaction id is the order's own.
    if (!('skip' in g)) {
      const params = (g.payload as { events: { params: Record<string, unknown> }[] }).events[0]!.params
      expect(params.transaction_id).toBeTruthy()
    }
  })

  it('GA4 sends with Meta consent withdrawn and no Meta row at all; Meta sends with Analytics withdrawn', async () => {
    const calls: string[] = []
    const send: Sender = {
      setup: { meta: { configured: true, testable: true }, ga4: { configured: true, testable: true } },
      meta: async (_e, mode) => (calls.push(`meta:${mode}`), { ok: true, body: { events_received: 1 } }),
      ga4: async (_p, mode) => (calls.push(`ga4:${mode}`), { ok: true, body: null }),
    }
    const ctx = (recheck: ConsentRecheck) => ({ setting: 'live' as const, liveAllowed: true, siteUrl: 'https://example.test', send, recheck })
    // Withdrawal after an earlier grant: re-checked right before the network call.
    const adsWithdrawn: ConsentRecheck = async () => ({ status: 'sending', order_status: 'confirmed', ads: 'withdrawn', analytics: 'granted' })
    expect((await processConversion(meta(order('granted', 'granted')), ctx(adsWithdrawn))).status).toBe('skipped')
    expect((await processConversion(ga4(order('granted', 'granted')), ctx(adsWithdrawn))).status).toBe('sent')
    const anaWithdrawn: ConsentRecheck = async () => ({ status: 'sending', order_status: 'confirmed', ads: 'granted', analytics: 'withdrawn' })
    expect((await processConversion(ga4(order('granted', 'granted')), ctx(anaWithdrawn))).status).toBe('skipped')
    expect((await processConversion(meta(order('granted', 'granted')), ctx(anaWithdrawn))).status).toBe('sent')
    expect(calls).toEqual(['ga4:live', 'meta:live'])
  })
})

describe('Run 25 admin pages (source contracts)', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
  it('order page puts the Verify step first in Next step, with an anchor, and no longer uses SignalStatus', () => {
    const s = read('src/app/admin/(panel)/orders/[id]/page.tsx')
    const anchor = s.indexOf('id="next-step"')
    const verify = s.indexOf('Verify: I’ve spoken to the customer')
    const nextStatus = s.indexOf('next.label', anchor)
    expect(anchor).toBeGreaterThan(-1)
    expect(verify).toBeGreaterThan(anchor)
    expect(s.match(/Verify: I’ve spoken to the customer/g)).toHaveLength(1)
    if (nextStatus > -1) expect(verify).toBeLessThan(nextStatus)
    expect(s).not.toMatch(/SignalStatus/)
    expect(s).toMatch(/OrderSignals/)
  })
  it('orders list has a To verify filter that only matches confirmed/delivered, unverified, not held, real orders', () => {
    expect(read('src/lib/admin/orders.ts')).toMatch(/key: 'verify'/)
    const l = read('src/lib/admin/load-orders.ts')
    expect(l).toMatch(/filter === 'verify'\) query = query\.in\('status', \['confirmed', 'delivered'\]\)\.is\('staff_verified_at', null\)\.is\('held_at', null\)\.eq\('is_test', false\)/)
  })
  it('conversions page never calls a GA4 send confirmed reporting, and never equates queued with accepted', () => {
    const s = read('src/app/admin/(panel)/meta/page.tsx')
    expect(s).toMatch(/not proof it was reported/)
    expect(s).toMatch(/“queued” is never the same as accepted/)
    expect(read('src/app/admin/(panel)/meta/SendEligible.tsx')).toMatch(/Queued is not accepted/)
  })
  it('order signals show advertising and analytics consent separately', () => {
    const s = read('src/components/admin/OrderSignals.tsx')
    expect(s).toMatch(/Advertising consent \(Meta\)/)
    expect(s).toMatch(/Analytics consent \(GA4\)/)
  })
})

// Run 19C: server-side consent withdrawal. Stub transports only: nothing leaves the test.
import { describe, expect, it } from 'vitest'
import { buildConversion, consentFor, processConversion, type ConsentRecheck, type OutboxRow, type Sender } from '@/lib/tracking/conversions'
import { parseConsent, withdrawalsFor } from '@/lib/tracking/consent'
import { STORAGE_GROUPS } from '@/content/cookies'

type O = NonNullable<OutboxRow['order']>
const order = (over: Partial<O> = {}): O => ({
  is_test: false,
  status: 'confirmed',
  source: 'website',
  created_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  confirmed_at: new Date(Date.now() - 3600_000).toISOString(),
  delivered_at: null,
  total_amount: 799,
  customer_email: 'ann@example.co.uk',
  customer_phone: '07700 900123',
  customer_name: 'Ann Smith',
  postcode: 'LS6 2AB',
  tracking_consent: 'granted',
  ads_consent: 'granted',
  analytics_consent: 'granted',
  customer_ip: '1.2.3.4',
  customer_user_agent: 'UA',
  meta_fbp: 'fb.1.1.1',
  meta_fbc: null,
  visitor_id: 'visitor-1',
  ga_client_id: '1.2',
  items: [{ variant_id: 'v1', quantity: 1, unit_price: 749, title: 'Ashton', option: 'Grey' }],
  ...over,
})
const meta = (o: O = order()): OutboxRow => ({ id: 'r1', platform: 'meta', event_name: 'Purchase', event_id: 'pe-1', attempts: 1, order: o })
const ga4 = (o: O = order()): OutboxRow => ({ id: 'r2', platform: 'ga4', event_name: 'purchase', event_id: 'pe-1', attempts: 1, order: o })

function stub(ok = true) {
  const calls: string[] = []
  const s: Sender & { calls: string[] } = {
    calls,
    setup: { meta: { configured: true, testable: true }, ga4: { configured: true, testable: true } },
    meta: async (_e, mode) => (calls.push(`meta:${mode}`), { ok, body: ok ? { events_received: 1 } : { error: 'transport' } }),
    ga4: async (_p, mode) => (calls.push(`ga4:${mode}`), { ok, body: null }),
  }
  return s
}
const live = (send: Sender, recheck?: ConsentRecheck) => ({ setting: 'live' as const, liveAllowed: true, siteUrl: 'https://example.test', send, recheck })
const answer = (ads: string, analytics: string, order_status = 'confirmed'): ConsentRecheck => async () => ({ status: 'sending', order_status, ads, analytics })

describe('Run 19C: withdrawal is captured from IDs already held, never created', () => {
  const granted = parseConsent('2.m1a1.1760000000')
  const held = { visitorId: '2d8293ef-5fe9-4836-89e3-dda6274b80a1', gaCookie: 'GA1.1.123.456' }

  it('Accept all → Essential only withdraws both purposes, each with its own ID', () => {
    expect(withdrawalsFor(granted, { marketing: false, analytics: false }, held, 1765400000)).toEqual([
      { purpose: 'ads', visitorId: held.visitorId, choiceAt: 1765400000 },
      { purpose: 'analytics', ga: held.gaCookie, choiceAt: 1765400000 },
    ])
  })
  it('ads-only and analytics-only withdrawals stay separate', () => {
    expect(withdrawalsFor(granted, { marketing: false, analytics: true }, held, 1).map((w) => w.purpose)).toEqual(['ads'])
    expect(withdrawalsFor(granted, { marketing: true, analytics: false }, held, 1).map((w) => w.purpose)).toEqual(['analytics'])
  })
  it('a first choice, a refusal with nothing held, or a grant records nothing (silence is not consent, refusal makes no ID)', () => {
    expect(withdrawalsFor(parseConsent(null), { marketing: false, analytics: false }, held, 1)).toEqual([])
    expect(withdrawalsFor(granted, { marketing: false, analytics: false }, { visitorId: null, gaCookie: null }, 1)).toEqual([])
    expect(withdrawalsFor(parseConsent('2.m0a0.1760000000'), { marketing: true, analytics: true }, held, 1)).toEqual([])
    expect(withdrawalsFor(parseConsent('2.m0a0.1760000000'), { marketing: false, analytics: false }, held, 1)).toEqual([])
  })
  it('the pending store is listed on the Cookies page', () => {
    expect(STORAGE_GROUPS.flatMap((g) => g.items).some((i) => i.name === 'hw-consent-withdrawal')).toBe(true)
  })
})

describe('Run 19C: the builder honours the state NOW, per purpose', () => {
  it('withdrawn advertising stops Meta but not GA4; withdrawn Analytics stops GA4 but not Meta', () => {
    const adsOff = order({ tracking_consent: 'withdrawn', ads_consent: 'withdrawn' })
    expect(buildConversion(meta(adsOff), 'x')).toEqual({ skip: 'advertising consent withdrawn after the order' })
    expect(buildConversion(ga4(adsOff), 'x')).toMatchObject({ platform: 'ga4' })
    const anaOff = order({ analytics_consent: 'withdrawn', ga_client_id: null })
    expect(buildConversion(ga4(anaOff), 'x')).toEqual({ skip: 'Analytics consent withdrawn after the order' })
    expect(buildConversion(meta(anaOff), 'x')).toMatchObject({ platform: 'meta' })
  })
  it('denied, unanswered and unverifiable all fail closed', () => {
    expect(buildConversion(meta(order({ tracking_consent: 'denied', ads_consent: 'denied' })), 'x')).toMatchObject({ skip: expect.stringMatching(/denied/) })
    expect(buildConversion(meta(order({ tracking_consent: 'unknown', ads_consent: 'unknown' })), 'x')).toMatchObject({ skip: expect.stringMatching(/not recorded/) })
    expect(buildConversion(meta(order({ tracking_consent: 'unverifiable', ads_consent: 'unverifiable' })), 'x')).toMatchObject({ skip: expect.stringMatching(/re-checked/) })
    expect(buildConversion(ga4(order({ analytics_consent: 'unverifiable', ga_client_id: null })), 'x')).toMatchObject({ skip: expect.stringMatching(/re-checked/) })
  })
  it('a state field can never widen the checkout snapshot, and an unknown value is not consent', () => {
    expect(consentFor(order({ tracking_consent: 'denied', ads_consent: 'granted' }), 'meta')).toBe('unknown')
    expect(consentFor(order({ ads_consent: 'maybe' }), 'meta')).toBe('unknown')
    expect(consentFor(order({ analytics_consent: 'granted', ga_client_id: null }), 'ga4')).toBe('unknown')
  })
  it('a manual (WhatsApp/phone) order never goes to GA4', () => {
    expect(buildConversion(ga4(order({ source: 'whatsapp' })), 'x')).toMatchObject({ skip: expect.stringMatching(/manual order/) })
  })
  it('a valid continuing grant still builds, with original event ID and time', () => {
    const o = order()
    const b = buildConversion(meta(o), 'x')
    if ('skip' in b) throw new Error(b.skip)
    expect(b.payload).toMatchObject({ event_id: 'pe-1', event_time: Math.floor(Date.parse(o.confirmed_at!) / 1000) })
  })
  it('expiry still wins: over 7 days for Meta, 71 hours for GA4', () => {
    const old = order({ confirmed_at: new Date(Date.now() - 8 * 86400_000).toISOString() })
    expect(buildConversion(meta(old), 'x')).toMatchObject({ skip: expect.stringMatching(/7 days/) })
    expect(buildConversion(ga4(order({ confirmed_at: new Date(Date.now() - 72 * 3600_000).toISOString() })), 'x')).toMatchObject({ skip: expect.stringMatching(/72 hours/) })
  })
})

describe('Run 19C: final gate right before the network call', () => {
  it('grant → queue → withdraw → dispatch: the transport is never called', async () => {
    const s = stub()
    const r = await processConversion(meta(), live(s, answer('withdrawn', 'granted')))
    expect(r).toEqual({ id: 'r1', status: 'skipped', skip_reason: 'advertising consent withdrawn after the order' })
    expect(s.calls).toEqual([])
    const g = await processConversion(ga4(), live(s, answer('granted', 'withdrawn')))
    expect(g).toMatchObject({ status: 'skipped', skip_reason: 'Analytics consent withdrawn after the order' })
    expect(s.calls).toEqual([])
  })
  it('a re-check that cannot answer sends nothing and leaves the row to retry (re-checked again then)', async () => {
    const s = stub()
    expect(await processConversion(meta(), live(s, async () => null))).toMatchObject({ status: 'failed', error: { message: expect.stringMatching(/not sent/) } })
    expect(await processConversion(meta(), live(s, async () => Promise.reject(new Error('db down'))))).toMatchObject({ status: 'failed' })
    expect(s.calls).toEqual([])
  })
  it('an order cancelled between claim and send is closed, not sent', async () => {
    const s = stub()
    expect(await processConversion(meta(), live(s, answer('granted', 'granted', 'cancelled')))).toMatchObject({ status: 'skipped', skip_reason: 'order cancelled' })
    expect(s.calls).toEqual([])
  })
  it('a still-valid grant is sent once; Meta must confirm receipt', async () => {
    const s = stub()
    expect(await processConversion(meta(), live(s, answer('granted', 'granted')))).toMatchObject({ status: 'sent', response: { events_received: 1 } })
    expect(s.calls).toEqual(['meta:live'])
  })
  it('a failed receipt transport is a failure to retry, never success', async () => {
    const s = stub(false)
    expect(await processConversion(meta(), live(s, answer('granted', 'granted')))).toMatchObject({ status: 'failed' })
  })
  it('a dry run asks nothing and sends nothing', async () => {
    const s = stub()
    let asked = 0
    const r = await processConversion(meta(), { ...live(s, async () => (asked++, { ads: 'granted', analytics: 'granted' })), setting: 'dry_run' })
    expect(r).toMatchObject({ status: 'skipped' })
    expect([asked, s.calls.length]).toEqual([0, 0])
  })
})

// Run 6 (Run 5 doc 08, HW-100150): an ad arrival's tags survive the visitor
// moving on before answering the cookie question, held in memory only, and
// nothing is stored or sent without advertising consent.
import { beforeEach, describe, expect, it } from 'vitest'
import { CONSENT_COOKIE } from '@/config/tracking'
import { ACCEPT_ALL, ESSENTIAL_ONLY, serialiseConsent } from '@/lib/tracking/consent'

class MemStore {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
}

const env = { href: '', cookie: '', referrer: '' }
const local = new MemStore()
const session = new MemStore()
Object.assign(globalThis, {
  window: { get location() { return { href: env.href } }, localStorage: local, sessionStorage: session, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true } },
  document: { get cookie() { return env.cookie }, set cookie(_v: string) {}, get referrer() { return env.referrer } },
})

const browser = await import('@/lib/tracking/browser')
const consent = (c: typeof ACCEPT_ALL) => (env.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(serialiseConsent({ ...c, at: Date.now() }))}`)

describe('arrival held in memory until consent (Run 6)', () => {
  beforeEach(() => {
    browser.resetArrivalForTest()
    local.m.clear()
    session.m.clear()
    env.cookie = ''
    env.referrer = 'https://m.facebook.com/'
  })

  it('keeps the ad landing across navigation, writes nothing before consent, and uses it once consent is given', () => {
    env.href = 'https://heartwellsofa.co.uk/christmas?utm_source=fb&utm_medium=paid_social&utm_campaign=xmas&meta_ad_id=120255571133520416&placement=Facebook_Mobile_Feed&fbclid=abc'
    browser.noteArrival()
    expect(browser.captureTouch()).toBeNull()
    env.href = 'https://heartwellsofa.co.uk/products/oakland-scattered-back-5-seater-corner'
    browser.noteArrival()
    expect(local.m.size + session.m.size).toBe(0)

    consent(ACCEPT_ALL)
    const got = browser.captureTouch()
    expect(got?.touch).toMatchObject({ source: 'fb', medium: 'paid_social', campaign: 'xmas', adId: '120255571133520416', placement: 'Facebook_Mobile_Feed', landing: '/christmas', referrer: 'm.facebook.com' })
    expect(got?.fbclid).toBe('abc')
    expect(browser.touchForOrder()).toMatchObject({ source: 'fb', landing: '/christmas' })
  })

  it('essential only: nothing captured, stored or returned', () => {
    env.href = 'https://heartwellsofa.co.uk/christmas?utm_source=fb&fbclid=abc'
    browser.noteArrival()
    consent(ESSENTIAL_ONLY)
    expect(browser.captureTouch()).toBeNull()
    expect(browser.touchForOrder()).toBeNull()
    expect(local.m.size + session.m.size).toBe(0)
  })

  it('a tagged address seen later in the same page-load replaces an untagged first render', () => {
    env.href = 'https://heartwellsofa.co.uk/christmas'
    browser.noteArrival()
    env.href = 'https://heartwellsofa.co.uk/christmas?utm_source=ig&utm_campaign=xmas'
    browser.noteArrival()
    expect(browser.arrivalForTest()?.search).toContain('utm_source=ig')
  })

  it('a later untagged page never replaces a tagged arrival, and an arrival already sent is not resent', () => {
    env.href = 'https://heartwellsofa.co.uk/?utm_source=fb'
    browser.noteArrival()
    env.href = 'https://heartwellsofa.co.uk/sofas'
    browser.noteArrival()
    expect(browser.arrivalForTest()?.search).toBe('?utm_source=fb')
    consent(ACCEPT_ALL)
    expect(browser.captureTouch()?.touch.source).toBe('fb')
    expect(browser.captureTouch()).toBeNull()
  })
})

// Tracking in the browser: the visitor's cookie choices, staff and QA
// exclusions, how the visit began, and track() for funnel events. Only
// called from client components.
//
// track() makes one event ID and uses it for the Pixel, GA4 and the server
// copy (/api/track), so Meta counts the event once. It does nothing for staff
// devices or QA visits, and the Pixel and the server copy wait for consent.

import { CONSENT_COOKIE, isPrivatePath, STAFF_COOKIE } from '@/config/tracking'
import { storedVisitIds } from '@/lib/basket/store'
import { visitStepFor, type VisitStep } from '@/lib/attribution/visit'
import { CONSENT_MAX_AGE, cookieDomains, cookiesToClear, parseConsent, serialiseConsent, withdrawalsFor, type Consent, type ConsentChoice, type Withdrawal } from './consent'
import { ga4Params, GA4_NAME, META_CUSTOM, pixelParams, type BrowserEventName, type EventData } from './events'

declare global {
  interface Window {
    fbq?: ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown }
    _fbq?: unknown
    gtag?: (...args: unknown[]) => void
    dataLayer?: unknown[]
    /** Which tags this page actually loaded. */
    __hwTracking?: { pixel: boolean; gtag: boolean }
  }
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`))
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null
}

function writeCookie(name: string, value: string, maxAge: number) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`
}

// Consent -------------------------------------------------------------------------

export const readConsent = (): Consent => parseConsent(readCookie(CONSENT_COOKIE))

export function visitIds() {
  return readConsent().marketing && !isStaffDevice() && !isQaVisit() ? storedVisitIds() : null
}

/** Deletes a cookie wherever it may have been set: host-only and on each parent domain. */
function deleteCookie(name: string) {
  for (const domain of ['', ...cookieDomains(window.location.hostname).map((d) => `; Domain=.${d}`)]) {
    document.cookie = `${name}=; Path=/; Max-Age=0${domain}`
  }
}

// Run 19C: a switch-off is told to our server before the IDs that link this browser to an
// order are deleted, so a queued or retried conversion is stopped too. The IDs wait here
// only until the server has recorded the withdrawal (flushWithdrawals), then go.
const WITHDRAW_KEY = 'hw-consent-withdrawal'

function pendingWithdrawals(): Withdrawal[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(WITHDRAW_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? (v as Withdrawal[]) : []
  } catch {
    return []
  }
}

/** Sends any withdrawal the server hasn't recorded yet. Safe to call on every page. */
export async function flushWithdrawals() {
  const items = pendingWithdrawals()
  if (items.length === 0) return
  try {
    const res = await fetch('/api/consent-withdrawal', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) })
    if (!res.ok) return
    const sent = new Set(items.map((i) => JSON.stringify(i)))
    const left = pendingWithdrawals().filter((i) => !sent.has(JSON.stringify(i)))
    if (left.length) window.localStorage.setItem(WITHDRAW_KEY, JSON.stringify(left))
    else window.localStorage.removeItem(WITHDRAW_KEY)
  } catch {
    // Kept for the next page.
  }
}

export function saveConsent(c: ConsentChoice) {
  const at = Math.floor(Date.now() / 1000)
  let withdrew = false
  try {
    const items = withdrawalsFor(readConsent(), c, { visitorId: window.localStorage.getItem('hw-ad-visitor'), gaCookie: readCookie('_ga') }, at)
    if (items.length) {
      window.localStorage.setItem(WITHDRAW_KEY, JSON.stringify([...pendingWithdrawals(), ...items].slice(-10)))
      withdrew = true
    }
  } catch {
    // Storage blocked: the cookie below still stops everything in this browser.
  }
  writeCookie(CONSENT_COOKIE, serialiseConsent(c, at), CONSENT_MAX_AGE)
  if (withdrew) void flushWithdrawals()
  // Switching Google or Meta off (Essential only, or later in Cookie settings) also removes their cookies.
  try {
    const names = document.cookie.split('; ').map((p) => p.slice(0, p.indexOf('=')))
    for (const name of cookiesToClear(c, names)) deleteCookie(name)
  } catch {
    // Never let tidying up stop the choice being saved.
  }
  if (!c.marketing) {
    try {
      window.localStorage.removeItem('hw-ad-visitor')
      window.localStorage.removeItem(TOUCH_KEY)
      for (const key of ['hw-session', 'hw-arrival', FBCLID_KEY, ARRIVAL_SENT]) window.sessionStorage.removeItem(key)
    } catch {
      // The server still checks consent before recording anything.
    }
  }
  window.dispatchEvent(new Event('hw:consent'))
}

/** For useSyncExternalStore: the raw cookie value, which changes only when the choice does. */
export const consentStore = {
  subscribe: (callback: () => void) => {
    window.addEventListener('hw:consent', callback)
    return () => window.removeEventListener('hw:consent', callback)
  },
  getSnapshot: () => readCookie(CONSENT_COOKIE) ?? '',
  getServerSnapshot: () => '',
}

export const openConsentSettings = () => window.dispatchEvent(new Event('hw:consent-open'))

// Staff devices and QA visits ------------------------------------------------------

export const isStaffDevice = () => readCookie(STAFF_COOKIE) === '1'

export function setStaffDevice(on: boolean) {
  writeCookie(STAFF_COOKIE, on ? '1' : '', on ? 400 * 24 * 60 * 60 : 0)
}

const QA_KEY = 'hw-qa'

/** ?qa=1 marks this visit (until the tab closes) as a test: no tracking, and orders are test orders. */
export function captureQa() {
  try {
    if (new URLSearchParams(window.location.search).get('qa') === '1') window.sessionStorage.setItem(QA_KEY, '1')
  } catch {
    // No storage: the flag is simply not kept.
  }
}

export function isQaVisit(): boolean {
  try {
    return window.sessionStorage.getItem(QA_KEY) === '1'
  } catch {
    return false
  }
}

// How the visit began ---------------------------------------------------------------

export interface Touch {
  source?: string
  medium?: string
  campaign?: string
  content?: string
  term?: string
  /** Meta's numeric IDs and placement from the ad's URL parameters (Run 4). */
  utmId?: string
  campaignId?: string
  adsetId?: string
  adId?: string
  placement?: string
  landing?: string
  referrer?: string
  at: number
}

const TOUCH_KEY = 'hw-touch'
const FBCLID_KEY = 'hw-fbclid'
const ARRIVAL_SENT = 'hw-arrival-sent'

/**
 * The campaign tags in an address (utm_*), trimmed. When a tag appears twice
 * the last one counts: Meta appends an ad's URL parameters after a catalogue
 * link's own tags.
 */
export function tagsFrom(search: string): Omit<Touch, 'at' | 'landing' | 'referrer'> {
  const q = new URLSearchParams(search)
  const get = (k: string) =>
    q
      .getAll(k)
      .map((v) => v.trim())
      .filter(Boolean)
      .at(-1)
      ?.slice(0, 200) || undefined
  const digits = (k: string) => {
    const v = get(k)
    return v && /^[0-9]{1,25}$/.test(v) ? v : undefined
  }
  const placement = get('placement')
  return {
    source: get('utm_source'),
    medium: get('utm_medium'),
    campaign: get('utm_campaign'),
    content: get('utm_content'),
    term: get('utm_term'),
    utmId: digits('utm_id'),
    campaignId: digits('meta_campaign_id') ?? digits('utm_id'),
    adsetId: digits('meta_adset_id') ?? digits('adset_id'),
    adId: digits('meta_ad_id') ?? digits('ad_id'),
    placement: placement && /^[A-Za-z0-9_.-]{1,60}$/.test(placement) ? placement : undefined,
  }
}

const hasTags = (t: Partial<Touch>) => Boolean(t.source || t.medium || t.campaign || t.content || t.term || t.campaignId || t.adId)

function readTouches(): { first?: Touch; last?: Touch } {
  try {
    return JSON.parse(window.localStorage.getItem(TOUCH_KEY) ?? '{}') as { first?: Touch; last?: Touch }
  } catch {
    return {}
  }
}

/**
 * Run 6 (Run 5 doc 08, HW-100150): the address this page-load arrived on,
 * held in memory only: never written to the device, never sent anywhere, and
 * gone when the tab closes or reloads. When the visitor allows advertising
 * measurement later, possibly on another page of the same visit, the touch is
 * taken from this arrival instead of from wherever they are by then, so an ad
 * click isn't lost because the banner was answered after moving on. Also kept
 * when a first render saw no query and the tagged address appears later in the
 * same page-load (in-app browsers).
 */
let arrivalSeen: { search: string; path: string; referrer?: string } | null = null

const isTagged = (search: string) => {
  const q = new URLSearchParams(search)
  return hasTags(tagsFrom(search)) || q.has('fbclid')
}

/** Called on every route change, before any consent check: memory only. */
export function noteArrival() {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    if (arrivalSeen && !(isTagged(url.search) && !isTagged(arrivalSeen.search))) return
    let referrer: string | undefined
    try {
      const r = document.referrer ? new URL(document.referrer) : null
      referrer = r && r.host !== url.host ? r.host : undefined
    } catch {
      referrer = undefined
    }
    arrivalSeen = { search: url.search, path: url.pathname, referrer }
  } catch {
    // Nothing remembered: the touch falls back to the current page, as before.
  }
}

/** For tests. */
export const arrivalForTest = () => arrivalSeen
export const resetArrivalForTest = () => {
  arrivalSeen = null
}

/**
 * Notes how this visit began: the first page of a visit, or any page an ad
 * link leads to. Returns what to send to /api/attribution, or null when
 * nothing new happened.
 */
export function captureTouch(): { touch: Touch; fbclid?: string } | null {
  if (!readConsent().marketing) return null
  try {
    const here = new URL(window.location.href)
    // The arrival's address when this page isn't tagged but the arrival was (consent given after navigating).
    const useArrival = Boolean(arrivalSeen && !isTagged(here.search) && isTagged(arrivalSeen.search) && window.sessionStorage.getItem(ARRIVAL_SENT) !== '1')
    const url = useArrival ? new URL(arrivalSeen!.path + arrivalSeen!.search, here.origin) : here
    const tags = tagsFrom(url.search)
    const fbclid = url.searchParams.get('fbclid')?.slice(0, 500) || undefined
    if (fbclid) window.sessionStorage.setItem(FBCLID_KEY, JSON.stringify({ fbclid, at: Date.now() }))
    const newVisit = window.sessionStorage.getItem(ARRIVAL_SENT) !== '1'
    if (!newVisit && !hasTags(tags) && !fbclid) return null
    let referrer: string | undefined = useArrival ? arrivalSeen!.referrer : undefined
    if (!useArrival) {
      try {
        const r = document.referrer ? new URL(document.referrer) : null
        referrer = r && r.host !== url.host ? r.host : undefined
      } catch {
        referrer = undefined
      }
    }
    const touch: Touch = { ...tags, landing: url.pathname, referrer, at: Date.now() }
    const stored = readTouches()
    if (hasTags(tags) || !stored.last) {
      const next = { first: stored.first ?? touch, last: touch }
      window.localStorage.setItem(TOUCH_KEY, JSON.stringify(next))
    }
    window.sessionStorage.setItem(ARRIVAL_SENT, '1')
    return { touch, fbclid }
  } catch {
    return null
  }
}

/** The ad click ID from this visit, if any (sent only with marketing consent). */
export function sessionFbclid(): { fbclid: string; at: number } | null {
  if (!readConsent().marketing) return null
  try {
    return JSON.parse(window.sessionStorage.getItem(FBCLID_KEY) ?? 'null') as { fbclid: string; at: number } | null
  } catch {
    return null
  }
}

/** What an order records about how the customer found us: the latest campaign, or the first. */
export function touchForOrder(): Touch | null {
  if (!readConsent().marketing) return null
  const { first, last } = readTouches()
  return last && hasTags(last) ? last : (first ?? last ?? null)
}

// Events ---------------------------------------------------------------------------

/** A random UUID (version 4), the event ID Meta uses to match the browser and server copies. */
export function newEventId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Older in-app browsers: the same thing by hand.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// Our own record of the visit ------------------------------------------------------

/**
 * Notes a step of this visit (a page, a basket add, starting checkout,
 * tapping Call) in our own statistics, so staff can match a phone or WhatsApp
 * order to it. Never for staff devices, QA visits or private pages, and not
 * without permission for advertising measurement.
 */
export function noteVisit(type: VisitStep, extra: { name?: string; value?: number; variantId?: string } = {}) {
  if (typeof window === 'undefined' || isStaffDevice() || isQaVisit() || isPrivatePath(window.location.pathname)) return
  const visit = visitIds()
  if (!visit) return
  try {
    void fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ visit, type, path: window.location.pathname, ...extra }),
    }).catch(() => {})
  } catch {
    // Best effort, like the rest of our statistics.
  }
}

type Copy = 'pixel' | 'ga4' | 'server' | 'visit'
interface HeldEvent {
  name: BrowserEventName
  data: EventData
  eventId: string
  path: string
  at: number
  /** The copies not sent yet. */
  left: Set<Copy>
}

/**
 * Run 28: events that happened before the cookie answer, or before a tag had
 * loaded. A visitor from an ad sees the sofa first and answers the cookie card
 * second, so that first product view used to be lost for good even when they
 * accepted. It waits here instead: in memory only, for 30 seconds, 20 at most.
 * Nothing leaves without a yes, and a no empties it.
 */
const held: HeldEvent[] = []
const HOLD_MS = 30_000
const HOLD_MAX = 20

/** Sends the copies allowed right now, drops the refused ones and leaves the ones still waiting. */
function sendCopies(e: HeldEvent) {
  const consent = readConsent()
  if (consent.at === null) return
  const loaded = window.__hwTracking
  if (!consent.marketing) for (const c of ['pixel', 'server', 'visit'] as const) e.left.delete(c)
  if (!consent.analytics) e.left.delete('ga4')
  try {
    if (e.left.has('pixel') && loaded?.pixel && window.fbq) {
      e.left.delete('pixel')
      window.fbq(META_CUSTOM.has(e.name) ? 'trackCustom' : 'track', e.name, pixelParams(e.data), { eventID: e.eventId })
    }
    if (e.left.has('ga4') && loaded?.gtag && window.gtag) {
      e.left.delete('ga4')
      window.gtag('event', GA4_NAME[e.name], ga4Params(e.data))
    }
  } catch {
    // A tag failing must never break the page.
  }
  if (e.left.delete('visit')) {
    const step = visitStepFor(e.name, e.data)
    if (step && e.path === window.location.pathname) noteVisit(step.type, { name: step.name, value: step.value, variantId: step.variantId })
  }
  if (e.left.delete('server')) {
    try {
      void fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ name: e.name, eventId: e.eventId, path: e.path, visitorId: visitIds()?.visitorId ?? null, data: e.data }),
      }).catch(() => {})
    } catch {
      // Ignore: the browser copy (if any) still counts.
    }
  }
}

/** Called when the cookie answer changes or a tag has loaded: sends what was waiting for it. */
export function flushHeldEvents() {
  const waiting = held.splice(0, held.length)
  if (isStaffDevice() || isQaVisit()) return
  for (const e of waiting) {
    if (Date.now() - e.at > HOLD_MS) continue
    sendCopies(e)
    if (e.left.size) held.push(e)
  }
}

/** A funnel event: Pixel, GA4 and the server copy, one event ID. Returns the ID. */
export function track(name: BrowserEventName, data: EventData = {}): string {
  const eventId = newEventId()
  if (typeof window === 'undefined') return eventId
  // The first event on a page can come before Tracking has read ?qa=1.
  captureQa()
  if (isStaffDevice() || isQaVisit() || isPrivatePath(window.location.pathname)) return eventId
  const event: HeldEvent = { name, data, eventId, path: window.location.pathname, at: Date.now(), left: new Set<Copy>(['pixel', 'ga4', 'server', 'visit']) }
  sendCopies(event)
  while (held.length && Date.now() - held[0]!.at > HOLD_MS) held.shift()
  if (event.left.size && held.length < HOLD_MAX) held.push(event)
  return eventId
}

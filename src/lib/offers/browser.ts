// The offers in the browser: claiming the ad-visitor offer when a visit lands
// from an ad, starting the welcome offer on a first visit, and small stores
// the offer strips subscribe to. Client components only.

import { newEventId, readCookie } from '@/lib/tracking/browser'
import { offerVisitorId } from '@/lib/basket/store'
import { classifyPaidLanding, OFFER_GENERATION_COOKIE, OFFER_UNTIL_COOKIE } from './paid'
import { WELCOME_UNTIL_COOKIE } from './welcome'

const CHANGED = 'hw:offer'
const CLAIMED = 'hw-offer-claimed'

export const offerStore = {
  subscribe(onChange: () => void) {
    window.addEventListener(CHANGED, onChange)
    return () => window.removeEventListener(CHANGED, onChange)
  },
  /** The end date (ISO) while an offer is live; '' otherwise. A string, so React can compare snapshots. */
  getSnapshot(): string {
    // A seasonal window's cookies (Run 3) are not an ad offer: never show them as one.
    if (readCookie(OFFER_GENERATION_COOKIE)) return ''
    const raw = readCookie(OFFER_UNTIL_COOKIE)
    return raw && new Date(raw).getTime() > Date.now() ? raw : ''
  },
  getServerSnapshot: () => '',
}

export const offerChanged = () => window.dispatchEvent(new Event(CHANGED))

// The seasonal window (Run 3) ----------------------------------------------------

/** Raw cookie state: "until|generation", or '' (a string so React can compare snapshots). */
export const seasonStore = {
  subscribe(onChange: () => void) {
    window.addEventListener(CHANGED, onChange)
    return () => window.removeEventListener(CHANGED, onChange)
  },
  getSnapshot(): string {
    const until = readCookie(OFFER_UNTIL_COOKIE)
    return until ? `${until}|${readCookie(OFFER_GENERATION_COOKIE) ?? ''}` : ''
  },
  getServerSnapshot: () => '',
}

let seasonAsking: Promise<void> | null = null

/**
 * During the season: asks the shop for this visitor's window when the browser
 * has none for this generation, or (Run 6, owner) when its window has ended:
 * the database then renews it once for this return visit, capped at the
 * season's end. A live window is never reset or extended, a revoked one never
 * comes back, so asking is harmless. At most once per page load.
 */
export function claimSeason(generation: string): Promise<void> {
  const until = Date.parse(readCookie(OFFER_UNTIL_COOKIE) ?? '')
  const live = Number.isFinite(until) && until > Date.now()
  if (!generation || (readCookie(OFFER_GENERATION_COOKIE) === generation && live)) return Promise.resolve()
  seasonAsking ??= (async () => {
    const visitorId = offerVisitorId()
    try {
      const res = await fetch('/api/season', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId: visitorId ?? newEventId() }),
      })
      if (res.ok) offerChanged()
    } catch {
      // No window shown this time; nothing is promised that checkout wouldn't honour.
    }
    // No window yet (shop busy, season not started): ask again on the next page.
    if (readCookie(OFFER_GENERATION_COOKIE) !== generation) seasonAsking = null
  })()
  return seasonAsking
}

/**
 * When this address came from an ad, asks the server for the offer (once per
 * ad address per visit). The server decides again; the page only asks.
 */
export async function claimOfferFromAd(): Promise<void> {
  const search = window.location.search
  const source = classifyPaidLanding(search)
  if (!source || session('get') === source) return
  const offerSearch = source === 'google_ads'
    ? 'utm_source=google&utm_medium=cpc'
    : 'utm_source=facebook&utm_medium=paid_social' + (source === 'meta_catalog' ? '&utm_campaign=catalogue' : '')
  // Some in-app browsers block storage; the offer still works, keyed to a one-off ID.
  const visitorId = offerVisitorId()
  try {
    const res = await fetch('/api/offer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: visitorId ?? newEventId(), search: offerSearch }),
    })
    if (!res.ok) return
    session('set', source)
    offerChanged()
  } catch {
    // No offer this time; the code still works at checkout.
  }
}

// The welcome offer ------------------------------------------------------------

const WELCOME_CHANGED = 'hw:welcome'
/** This page has asked the shop and has its answer (none, when the cookie didn't come back). */
let welcomeAsked = false
let welcomeAsking: Promise<void> | null = null

export const welcomeStore = {
  subscribe(onChange: () => void) {
    window.addEventListener(WELCOME_CHANGED, onChange)
    return () => window.removeEventListener(WELCOME_CHANGED, onChange)
  },
  /**
   * The offer's end (ISO, possibly past) once the shop has said; 'none' when
   * it has no offer for this browser; '' while that isn't known yet.
   */
  getSnapshot(): string {
    return readCookie(WELCOME_UNTIL_COOKIE) || (welcomeAsked ? 'none' : '')
  },
  getServerSnapshot: () => '',
}

/**
 * On a visit without the welcome cookie, asks the shop for this visitor's
 * welcome offer (the database starts it on the first visit and never again).
 * Once per page; the cookie then answers every later page.
 */
export function claimWelcome(): Promise<void> {
  if (readCookie(WELCOME_UNTIL_COOKIE) || welcomeAsked) return Promise.resolve()
  welcomeAsking ??= (async () => {
    // Some in-app browsers block storage; the offer is then keyed to a one-off ID and this browser's cookie.
    const visitorId = offerVisitorId()
    try {
      await fetch('/api/welcome', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId: visitorId ?? newEventId() }),
      })
    } catch {
      // No offer shown this time; nothing promised that checkout wouldn't honour.
    }
    welcomeAsked = true
    window.dispatchEvent(new Event(WELCOME_CHANGED))
  })()
  return welcomeAsking
}

function session(op: 'get' | 'set', value = ''): string | null {
  try {
    if (op === 'set') window.sessionStorage.setItem(CLAIMED, value)
    return window.sessionStorage.getItem(CLAIMED)
  } catch {
    return null
  }
}

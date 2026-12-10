// The conversion outbox's sender: Purchase and OrderDelivered to Meta, and
// purchase to GA4, built from the database's own order, never the browser.
// buildConversion is pure (tested); processConversion applies the mode.

import { effectiveMode, type TrackingMode } from '@/config/tracking'
import type { Json } from '@/types/database'
import { actionSourceFor, metaEvent, tooOldForMeta } from './meta-event'
import { ga4Purchase } from './ga4-event'

export interface OutboxOrder {
  is_test: boolean
  status: string
  source: string
  created_at: string
  confirmed_at: string | null
  delivered_at: string | null
  total_amount: number
  customer_email: string | null
  customer_phone: string
  customer_name: string
  postcode: string
  tracking_consent: string
  customer_ip: string | null
  customer_user_agent: string | null
  meta_fbp: string | null
  meta_fbc: string | null
  visitor_id: string | null
  ga_client_id: string | null
  ga_session_id?: string | null
  /** Run 19C: the per-purpose state NOW (checkout choice, then any later withdrawal). */
  ads_consent?: string
  analytics_consent?: string
  items: { variant_id: string | null; quantity: number; unit_price: number; title: string; option: string | null }[]
}

export interface OutboxRow {
  id: string
  platform: 'meta' | 'ga4' | 'google_ads'
  event_name: string
  event_id: string
  attempts: number
  order: OutboxOrder | null
}

/** GA4's Measurement Protocol keeps an event's own time only up to 72 hours back; 71 leaves room for retries. */
export const GA4_WINDOW_MS = 71 * 60 * 60 * 1000
export const tooOldForGa4 = (time: Date, now = new Date()) => now.getTime() - time.getTime() >= GA4_WINDOW_MS
export const GA4_TOO_OLD = 'more than 72 hours old (GA4 would date it today)'
export const GA4_MANUAL = 'manual order: no Analytics consent recorded'

/** Run 19C: what each consent state means for a send. Only 'granted' sends. */
export type ConsentState = 'granted' | 'denied' | 'unknown' | 'withdrawn' | 'unverifiable'
export const ADS_SKIP: Record<Exclude<ConsentState, 'granted'>, string> = {
  denied: 'advertising consent denied at checkout',
  unknown: 'advertising measurement consent not recorded',
  withdrawn: 'advertising consent withdrawn after the order',
  unverifiable: 'advertising consent can’t be re-checked (ordered before withdrawals were recorded)',
}
export const ANALYTICS_SKIP: Record<Exclude<ConsentState, 'granted'>, string> = {
  denied: 'Analytics consent denied at checkout',
  unknown: 'consented Google Analytics identifier not recorded',
  withdrawn: 'Analytics consent withdrawn after the order',
  unverifiable: 'Analytics consent can’t be re-checked (ordered before withdrawals were recorded)',
}
const asState = (v: string | null | undefined): ConsentState =>
  v === 'granted' || v === 'denied' || v === 'withdrawn' || v === 'unverifiable' ? v : 'unknown'

/** The state for one platform; the old checkout field only ever narrows it. Unknown fails closed. */
export function consentFor(o: OutboxOrder, platform: 'meta' | 'ga4'): ConsentState {
  if (platform === 'meta') {
    const s = asState(o.ads_consent ?? o.tracking_consent)
    return s === 'granted' && o.tracking_consent !== 'granted' ? 'unknown' : s
  }
  if (o.source !== 'website') return 'unknown'
  if (!o.ga_client_id) return o.analytics_consent && o.analytics_consent !== 'granted' ? asState(o.analytics_consent) : 'unknown'
  // An older database that does not send the state yet: the client id alone is the old rule.
  return o.analytics_consent === undefined ? 'granted' : asState(o.analytics_consent)
}

export type Built = { platform: 'meta' | 'ga4'; payload: Record<string, unknown> } | { skip: string }

export function buildConversion(row: OutboxRow, siteUrl: string, now = new Date()): Built {
  const o = row.order
  if (!o) return { skip: 'the order no longer exists' }
  if (o.status === 'cancelled') return { skip: 'order cancelled' }
  const ads = consentFor(o, 'meta')
  const consented = ads === 'granted'

  if (row.platform === 'meta') {
    if (ads !== 'granted') return { skip: ADS_SKIP[ads] }
    const at = row.event_name === 'OrderDelivered' ? o.delivered_at : o.confirmed_at
    if (!at) return { skip: 'no date for this event' }
    const time = new Date(at)
    if (tooOldForMeta(time, now)) return { skip: 'more than 7 days old (Meta refuses these)' }
    const contents = o.items.filter((i) => i.variant_id).map((i) => ({ id: i.variant_id!, quantity: i.quantity, item_price: Number(i.unit_price) }))
    return {
      platform: 'meta',
      payload: metaEvent({
        name: row.event_name,
        eventId: row.event_id,
        time,
        actionSource: actionSourceFor(o.source),
        sourceUrl: `${siteUrl}/checkout`,
        user: {
          email: o.customer_email,
          phone: o.customer_phone,
          name: o.customer_name,
          postcode: o.postcode,
          externalId: o.visitor_id,
          ip: o.source === 'website' ? o.customer_ip : null,
          userAgent: o.source === 'website' ? o.customer_user_agent : null,
          fbp: o.meta_fbp,
          fbc: o.meta_fbc,
        },
        custom: { value: Number(o.total_amount), contents, numItems: o.items.reduce((n, i) => n + i.quantity, 0) },
      }),
    }
  }

  if (row.platform === 'ga4') {
    // Only website checkout records Analytics consent with the client id (Run 19B).
    if (o.source !== 'website') return { skip: GA4_MANUAL }
    const analytics = consentFor(o, 'ga4')
    if (analytics !== 'granted' || !o.ga_client_id) return { skip: ANALYTICS_SKIP[analytics === 'granted' ? 'unknown' : analytics] }
    if (!o.confirmed_at) return { skip: 'not confirmed' }
    // GA4 dates an event older than 72 hours to the moment it arrives, which would
    // move the sale forward in time (Run 19): such a purchase is closed, not re-dated.
    if (tooOldForGa4(new Date(o.confirmed_at), now)) return { skip: GA4_TOO_OLD }
    return {
      platform: 'ga4',
      payload: ga4Purchase(
        {
          eventId: row.event_id,
          clientId: o.ga_client_id,
          sessionId: o.ga_session_id ?? null,
          consented,
          time: new Date(o.confirmed_at),
          value: Number(o.total_amount),
          items: o.items.map((i) => ({ variantId: i.variant_id, title: i.title, option: i.option, quantity: i.quantity, unitPrice: Number(i.unit_price) })),
        },
        now,
      ),
    }
  }
  return { skip: `${row.platform} isn’t set up` }
}

export interface ReportResult {
  id: string
  status: 'sent' | 'failed' | 'skipped'
  skip_reason?: string
  response?: Json | null
  error?: Json | null
  log?: { platform: 'meta' | 'ga4'; event_name: string; event_id: string; mode: TrackingMode; status: 'logged' | 'sent' | 'failed'; is_test: boolean; payload: Json; response: Json | null }
}

export interface Sender {
  setup: { meta: { configured: boolean; testable: boolean }; ga4: { configured: boolean; testable: boolean } }
  meta: (events: object[], mode: 'test' | 'live') => Promise<{ ok: boolean; body: Json | null }>
  ga4: (payload: object, mode: 'test' | 'live') => Promise<{ ok: boolean; body: Json | null }>
}

/** One outbox row, start to finish, in whatever mode applies. Never throws. */
/**
 * Run 19C: asked immediately before each network call. The database answers from
 * the order and the withdrawal record as they are now; null means it couldn't answer.
 */
export type ConsentRecheck = (row: OutboxRow) => Promise<{ status?: string; order_status?: string; ads: string; analytics: string } | null>

export async function processConversion(
  row: OutboxRow,
  ctx: { setting: TrackingMode; liveAllowed: boolean; siteUrl: string; send: Sender; recheck?: ConsentRecheck },
): Promise<ReportResult> {
  const built = buildConversion(row, ctx.siteUrl)
  if ('skip' in built) return { id: row.id, status: 'skipped', skip_reason: built.skip }
  const isTest = row.order?.is_test ?? true
  const mode = effectiveMode(ctx.setting, ctx.send.setup[built.platform], { liveAllowed: ctx.liveAllowed, isTest })
  const log = { platform: built.platform, event_name: row.event_name, event_id: row.event_id, is_test: isTest, payload: built.payload as unknown as Json }

  if (mode === 'dry_run') {
    return {
      id: row.id,
      status: 'skipped',
      skip_reason: isTest ? 'test order: built, not sent (dry run)' : 'built, not sent: tracking isn’t live (dry run)',
      log: { ...log, mode, status: 'logged', response: null },
    }
  }
  // The final gate: a withdrawal recorded after this batch was claimed still stops the send.
  // Without an answer nothing goes; the row retries later and is checked again.
  if (ctx.recheck) {
    const now = await ctx.recheck(row).catch(() => null)
    if (!now) return { id: row.id, status: 'failed', error: { message: 'consent re-check unavailable: not sent' } }
    if (now.order_status === 'cancelled') return { id: row.id, status: 'skipped', skip_reason: 'order cancelled' }
    const state = asState(built.platform === 'meta' ? now.ads : now.analytics)
    if (state !== 'granted') return { id: row.id, status: 'skipped', skip_reason: built.platform === 'meta' ? ADS_SKIP[state] : ANALYTICS_SKIP[state] }
  }
  try {
    const result = built.platform === 'meta' ? await ctx.send.meta([built.payload], mode) : await ctx.send.ga4(built.payload, mode)
    if (mode === 'test') {
      // Test events never count, so the row is closed either way.
      return {
        id: row.id,
        status: 'skipped',
        skip_reason: result.ok ? 'sent as a test event' : 'test event refused (see the response)',
        response: result.body,
        log: { ...log, mode, status: result.ok ? 'sent' : 'failed', response: result.body },
      }
    }
    return result.ok
      ? { id: row.id, status: 'sent', response: result.body }
      : { id: row.id, status: 'failed', error: result.body, log: { ...log, mode, status: 'failed', response: result.body } }
  } catch (e) {
    return { id: row.id, status: 'failed', error: { message: e instanceof Error ? e.message : String(e) } }
  }
}

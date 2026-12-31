'use server'

import { after } from 'next/server'
import { cookies, headers } from 'next/headers'
import { z } from 'zod'
import { APP_ENV } from '@/config/env'
import { createAdminClient, SUPABASE_SECRET_CONFIGURED } from '@/lib/supabase/admin'
import { clientIp, rateLimit } from '@/lib/http/rate-limit'
import { ADDRESS_LOOKUP_CONFIGURED, findAddresses, LookupError } from '@/lib/address/lookup'
import { classifyDeliveryPostcode, resolveDeliveryPostcode } from '@/lib/delivery/postcode'
import { explainOrderError, OrderInput, orderPayload, pricingPayload, QuoteInput, testReason, type OrderTracking, type PlainError } from '@/lib/checkout/order'
import { CONSENT_COOKIE, STAFF_COOKIE } from '@/config/tracking'
import { parseConsent } from '@/lib/tracking/consent'
import { ga4ClientIdFromCookie, ga4SessionIdFromCookie, ga4StreamCookie } from '@/lib/tracking/ga4-event'
import { TRACKING } from '@/config/tracking'
import { sendOrderPlacedEmails } from '@/lib/checkout/notify'
import { isUkPhone, formatUkPhone } from '@/lib/checkout/phone'
import { OFFER_COOKIE, OFFER_UNTIL_COOKIE, offerToken } from '@/lib/offers/paid'
import { WELCOME_COOKIE } from '@/lib/offers/welcome'

const UNAVAILABLE: PlainError = {
  code: 'UNAVAILABLE',
  message: 'Sorry, online checkout isn’t available just now. Please ring us and we’ll take your order by phone.',
}
const SLOW_DOWN: PlainError = { code: 'RATE_LIMITED', message: 'That’s a lot of tries in a short time. Please wait a minute and try again.' }

export interface CheckoutQuote {
  itemsSubtotal: number
  discountAmount: number
  discountTier: string | null
  codeValid: boolean
  promotionCode: string | null
  /** The ad-visitor offer is live (it, a code or the welcome offer applies, whichever takes the most off). */
  adOffer: boolean
  /** Which offer the discount is: an offer code, the ad offer or the welcome offer. */
  offerSource: 'manual_code' | 'paid_entitlement' | 'welcome' | 'event' | null
  /** The Christmas and New Year event's part: £ off made-to-order sofas, how many, and what the other pieces got (from which offer). */
  eventAmount: number
  eventUnits: number
  restAmount: number
  restSource: 'manual_code' | 'paid_entitlement' | 'welcome' | null
  /** The code typed is CHRISTMAS/NEWYEAR inside its dates: the event, nothing extra. */
  codeIsEventAlias: boolean
  /** The welcome offer is live, and what it would take off. */
  welcome: boolean
  welcomeAmount: number
  /** What a code (or the ad offer) would take off, to explain why the welcome offer won. */
  codeAmount: number
  /** The minimum order, and whether these pieces fall short of it. */
  minimumOrder: number
  belowMinimum: boolean
  delivery: {
    floor: number
    hasLift: boolean
    upstairs: number
    assembly: number
    removalSeats: number | null
    removal: number
    /** A charged delivery area's price (0 for the free rest of the mainland) and its name. */
    areaFee: number
    areaName: string | null
    total: number
  }
  deliveryTotal: number
  total: number
  hasMadeToOrder: boolean
}

const num = (v: unknown) => Number(v ?? 0)

/** The database's own price for this basket and these extras: the figure the order must match. */
export async function quoteCheckout(input: unknown): Promise<{ ok: true; quote: CheckoutQuote } | { ok: false; error: PlainError }> {
  const parsed = QuoteInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: { code: 'BAD_INPUT', field: 'basket', message: 'Please check your basket.' } }
  if (!rateLimit(`quote:${await clientIp()}`, 120, 60_000)) return { ok: false, error: SLOW_DOWN }
  if (!SUPABASE_SECRET_CONFIGURED) return { ok: false, error: UNAVAILABLE }

  const jar = await cookies()
  const token = offerToken(jar.get(OFFER_COOKIE)?.value)
  // The welcome offer's cookie stays after it ends, so an ended offer stays ended on this browser.
  const welcomeToken = offerToken(jar.get(WELCOME_COOKIE)?.value)
  const { data, error } = await createAdminClient().rpc('price_order', { p_input: pricingPayload(parsed.data, token, welcomeToken) })
  if (error) return { ok: false, error: explainOrderError(error.message) }
  const r = data as Record<string, unknown>
  // An ad offer that has ended (or was withdrawn) stops showing anywhere.
  if (token && r.entitlement_valid !== true && r.season_ended !== true) {
    jar.delete(OFFER_COOKIE)
    jar.delete(OFFER_UNTIL_COOKIE)
  }
  const d = (r.delivery ?? {}) as Record<string, unknown>
  const source = r.offer_source
  return {
    ok: true,
    quote: {
      itemsSubtotal: num(r.items_subtotal),
      discountAmount: num(r.discount_amount),
      discountTier: (r.discount_tier as string | null) ?? null,
      codeValid: r.code_valid === true,
      promotionCode: (r.promotion_code as string | null) ?? null,
      adOffer: r.entitlement_valid === true,
      offerSource: source === 'manual_code' || source === 'paid_entitlement' || source === 'welcome' || source === 'event' ? source : null,
      eventAmount: num(r.event_amount),
      eventUnits: num(r.event_units),
      restAmount: num(r.rest_amount),
      restSource: r.rest_source === 'manual_code' || r.rest_source === 'paid_entitlement' || r.rest_source === 'welcome' ? r.rest_source : null,
      codeIsEventAlias: r.code_is_event_alias === true,
      welcome: r.welcome_valid === true,
      welcomeAmount: num(r.welcome_amount),
      codeAmount: num(r.code_amount),
      minimumOrder: num(r.minimum_order),
      belowMinimum: r.below_minimum === true,
      delivery: {
        floor: num(d.floor),
        hasLift: d.has_lift === true,
        upstairs: num(d.upstairs),
        assembly: num(d.assembly),
        removalSeats: d.removal_seats === null || d.removal_seats === undefined ? null : num(d.removal_seats),
        removal: num(d.removal),
        areaFee: num(d.area_fee),
        areaName: ((d.area as Record<string, unknown> | null)?.name as string | undefined) ?? null,
        total: num(d.total),
      },
      deliveryTotal: num(r.delivery_total),
      total: num(r.total_amount),
      hasMadeToOrder: r.has_made_to_order === true,
    },
  }
}

/** Addresses at a postcode, when a lookup provider is set up. */
export async function lookupAddresses(postcode: unknown): Promise<{ available: boolean; addresses: string[]; notFound?: boolean }> {
  if (typeof postcode !== 'string' || postcode.length > 10 || !ADDRESS_LOOKUP_CONFIGURED) return { available: false, addresses: [] }
  if (classifyDeliveryPostcode(postcode).kind === 'invalid') return { available: true, addresses: [], notFound: true }
  if (!rateLimit(`lookup:${await clientIp()}`, 30, 60_000)) return { available: false, addresses: [] }
  try {
    return { available: true, addresses: await findAddresses(postcode) }
  } catch (error) {
    if (error instanceof LookupError && error.kind === 'not_found') return { available: true, addresses: [], notFound: true }
    return { available: false, addresses: [] }
  }
}

export type PlaceOrderResult = { ok: true; id: string; reference: string } | { ok: false; error: PlainError }

/**
 * Places the order. The database prices it again from the catalogue and
 * settings, checks the postcode, and refuses it if the total the customer saw
 * doesn't match. Emails go out after the response, so a slow mail server
 * never holds up (or undoes) an order.
 */
export async function placeOrder(input: unknown): Promise<PlaceOrderResult> {
  const parsed = OrderInput.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = String(issue?.path[0] ?? '')
    const known = ['name', 'phone', 'email', 'postcode', 'date'] as const
    return {
      ok: false,
      error: {
        code: 'BAD_INPUT',
        field: field === 'shippingAddress' ? 'address' : field === 'preferredDate' ? 'date' : (known as readonly string[]).includes(field) ? (field as PlainError['field']) : 'basket',
        message: issue?.message && !issue.message.startsWith('Invalid') ? issue.message : 'Please check the details you entered.',
      },
    }
  }
  const order = parsed.data
  if (order.website) return { ok: false, error: explainOrderError('') }
  if (!rateLimit(`order:${await clientIp()}`, 6, 10 * 60_000)) return { ok: false, error: SLOW_DOWN }
  if (!SUPABASE_SECRET_CONFIGURED) return { ok: false, error: UNAVAILABLE }

  // The same postcode decision the database makes, using the address lookup for the two mixed districts.
  const { classification, evidence } = await resolveDeliveryPostcode(order.postcode, findAddresses)
  if (classification.kind === 'invalid') return { ok: false, error: explainOrderError('INVALID_POSTCODE') }
  if (classification.kind !== 'classified' || classification.zone !== 'MAINLAND_STANDARD') return { ok: false, error: explainOrderError('NOT_MAINLAND') }

  // Consent and Meta's and Google's cookies come from the request itself, never from the page.
  const jar = await cookies()
  const tracking: OrderTracking = {
    consent: parseConsent(jar.get(CONSENT_COOKIE)?.value),
    staffDevice: jar.get(STAFF_COOKIE)?.value === '1',
    fbp: jar.get('_fbp')?.value ?? null,
    fbc: jar.get('_fbc')?.value ?? null,
    gaClientId: ga4ClientIdFromCookie(jar.get('_ga')?.value),
    gaSessionId: ga4SessionIdFromCookie(jar.get(ga4StreamCookie(TRACKING.ga4Id) ?? '')?.value),
    ip: await clientIp(),
    userAgent: (await headers()).get('user-agent')?.slice(0, 400) ?? null,
  }
  const offer = offerToken(jar.get(OFFER_COOKIE)?.value)
  const welcome = offerToken(jar.get(WELCOME_COOKIE)?.value)
  const payload = orderPayload(
    { ...order, postcode: classification.postcode },
    { appEnv: APP_ENV, mixedAreaEvidence: evidence, tracking, offerToken: offer, welcomeToken: welcome },
  )
  const db = createAdminClient()
  // Run 28: sent with a key, a repeated press returns the order already made. Without the
  // function in the database (a rollback) orders go in as before.
  let saved = order.submissionKey
    ? await db.rpc('place_order_once', { p_key: order.submissionKey, p_input: payload })
    : await db.rpc('place_order', { p_input: payload })
  if (order.submissionKey && saved.error?.code === 'PGRST202') saved = await db.rpc('place_order', { p_input: payload })
  if (saved.error) return { ok: false, error: explainOrderError(saved.error.message) }

  const placed = saved.data as { id: string; reference: string; replayed?: boolean }
  // The first send did everything below (attribution, reminders, emails).
  if (placed.replayed) return { ok: true, id: placed.id, reference: placed.reference }
  // GA4's session ID (Run 4), with analytics consent and the client ID it belongs to only.
  if (tracking.consent.analytics && tracking.gaClientId && tracking.gaSessionId) {
    const { error: gaError } = await db.from('orders').update({ ga_session_id: tracking.gaSessionId }).eq('id', placed.id)
    if (gaError) console.error('ga session id not saved', gaError.message)
  }
  // Run 6 (Run 5 doc 08): with advertising consent, fill only EMPTY campaign fields from this same
  // visitor, session and arrival, and only from evidence the database stamped before the order.
  // Evidence that arrived later is left for staff (Source review). Before its migration the function
  // doesn't exist; the order is unaffected either way.
  if (tracking.consent.marketing) {
    const { data: enriched, error: enrichError } = await db.rpc('enrich_order_attribution', { p_order_id: placed.id })
    if (enrichError && !/does not exist|schema cache/i.test(enrichError.message)) console.error('attribution enrichment failed', enrichError.message)
    else if (enriched && (enriched as { result?: string }).result === 'filled') console.info('order attribution filled from same arrival', placed.reference)
  }
  if (order.reminderId) {
    const { error: reminderError } = await db.from('basket_reminder_leads')
      .update({ status: 'converted', converted_order_id: placed.id, email: null, phone: null, basket: [] })
      .eq('session_id', order.reminderId).eq('is_test', payload.is_test).eq('status', 'active')
    if (reminderError) console.error('basket reminder update failed', reminderError.message)
  }
  after(async () => {
    try {
      await sendOrderPlacedEmails(placed.id)
    } catch (e) {
      console.error('order emails failed', placed.id, e)
    }
  })
  return { ok: true, id: placed.id, reference: placed.reference }
}

const ReminderInput = z.object({
  reminderId: z.uuid(),
  email: z.union([z.literal(''), z.email().max(254)]),
  phone: z.string().max(30),
  emailOptIn: z.boolean(),
  whatsAppOptIn: z.boolean(),
  name: z.string().max(120),
  basket: z.array(z.object({ title: z.string().max(200), option: z.string().max(200), quantity: z.number().int().min(1).max(10), slug: z.string().max(200) })).max(30),
})

/**
 * "Remind me about my basket": saved only with the shopper's tick, kept at
 * most 90 days, and marked converted automatically if they go on to order.
 */
export async function saveBasketReminder(input: unknown): Promise<{ ok: boolean }> {
  const parsed = ReminderInput.safeParse(input)
  if (!parsed.success || !SUPABASE_SECRET_CONFIGURED) return { ok: false }
  const r = parsed.data
  const phoneOk = isUkPhone(r.phone)
  const emailOptIn = r.emailOptIn && r.email !== ''
  const whatsAppOptIn = r.whatsAppOptIn && phoneOk
  if (!emailOptIn && !whatsAppOptIn) return { ok: false }
  if (!rateLimit(`reminder:${await clientIp()}`, 10, 10 * 60_000)) return { ok: false }
  const { error } = await createAdminClient()
    .from('basket_reminder_leads')
    .upsert(
      {
        visitor_id: r.reminderId,
        session_id: r.reminderId,
        arrival_id: r.reminderId,
        email: r.email || null,
        phone: phoneOk ? formatUkPhone(r.phone) : null,
        email_opt_in: emailOptIn,
        whatsapp_opt_in: whatsAppOptIn,
        consent_copy_version: 'checkout-2026-10',
        basket: r.basket,
        is_test: testReason({ name: r.name, email: r.email }, APP_ENV) !== null,
        status: 'active',
      },
      { onConflict: 'session_id' },
    )
  return { ok: !error }
}

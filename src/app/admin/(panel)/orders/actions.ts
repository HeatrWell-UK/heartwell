'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z } from 'zod'
import { adminGuard } from '@/lib/auth/admin'
import { createClient } from '@/lib/supabase/server'
import { holdReason, isStatus } from '@/lib/admin/orders'
import { sendStatusEmail, shopContact } from '@/lib/checkout/notify'
import { sendEmail } from '@/lib/email/send'
import { receiptEmail } from '@/lib/email/receipt'
import { getOrder } from '@/lib/admin/load-orders'
import { toEmailData } from '@/lib/admin/order-view'
import { isUkPhone, formatUkPhone } from '@/lib/checkout/phone'
import { SMTP_CONFIGURED } from '@/config/email'
import { sendReviewRequest, type ReviewRequestRow } from '@/lib/leads/notify'
import { referenceKind } from '@/lib/attribution/visit'
import type { FoundVisit } from '@/lib/admin/visits'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
const back = (id: string, params: Record<string, string>) => `/admin/orders/${id}?${new URLSearchParams(params).toString()}`

/** The database's refusals, as a short code the order page explains. */
const codeOf = (message: string) => message.match(/^([A-Z_]+)/)?.[1] ?? 'FAILED'

export async function changeStatus(form: FormData) {
  const id = field(form, 'id')
  const status = field(form, 'status')
  const reason = field(form, 'reason').slice(0, 300) || null
  if (!UUID.test(id) || !isStatus(status)) redirect('/admin/orders')
  const denied = await adminGuard()
  if (denied) redirect('/login')
  if (status === 'cancelled' && !reason) redirect(back(id, { error: 'REASON_NEEDED' }))

  const { error } = await (await createClient()).rpc('set_order_status', { p_order_id: id, p_status: status, p_reason: reason ?? undefined })
  if (error) redirect(back(id, { error: codeOf(error.message) }))
  after(async () => {
    try {
      await sendStatusEmail(id, status, reason)
    } catch (e) {
      console.error('status email failed', id, e)
    }
  })
  revalidatePath('/admin/orders')
  redirect(back(id, { moved: status }))
}

/**
 * Put an order on hold (can't reach them, or they asked to wait) or release it.
 * A confirmed order goes back to Waiting; nothing is emailed: staff tell them on WhatsApp.
 */
export async function setHold(form: FormData) {
  const id = field(form, 'id')
  const hold = field(form, 'hold') === 'true'
  if (!UUID.test(id)) redirect('/admin/orders')
  if (await adminGuard()) redirect('/login')
  const reason = hold ? holdReason(field(form, 'reason'), field(form, 'note')) : null
  if (hold && !reason) redirect(back(id, { error: 'HOLD_REASON_NEEDED' }))
  const { error } = await (await createClient()).rpc('set_order_hold', { p_order_id: id, p_hold: hold, p_reason: reason ?? undefined })
  if (error) redirect(back(id, { error: codeOf(error.message) }))
  revalidatePath('/admin/orders')
  redirect(back(id, { done: hold ? 'held' : 'released' }))
}

export async function setTestFlag(form: FormData) {
  const id = field(form, 'id')
  const isTest = field(form, 'isTest') === 'true'
  if (!UUID.test(id)) redirect('/admin/orders')
  if (await adminGuard()) redirect('/login')
  const { error } = await (await createClient()).rpc('set_order_test', { p_order_id: id, p_is_test: isTest, p_reason: isTest ? field(form, 'reason').slice(0, 200) || 'marked by staff' : undefined })
  if (error) redirect(back(id, { error: codeOf(error.message) }))
  revalidatePath('/admin/orders')
  redirect(back(id, { done: isTest ? 'test_on' : 'test_off' }))
}

export async function setAttribution(form: FormData) {
  const id = field(form, 'id')
  if (!UUID.test(id)) redirect('/admin/orders')
  if (await adminGuard()) redirect('/login')
  const { error } = await (await createClient()).rpc('set_order_attribution', { p_order_id: id, p_source: field(form, 'source'), p_note: field(form, 'note') })
  if (error) redirect(back(id, { error: codeOf(error.message) }))
  redirect(back(id, { done: 'source' }))
}

/** A deposit paid before delivery: the driver collects the rest; Meta and Google still see the whole sale. */
export async function setDeposit(form: FormData) {
  const id = field(form, 'id')
  if (!UUID.test(id)) redirect('/admin/orders')
  if (await adminGuard()) redirect('/login')
  const raw = field(form, 'deposit').replace(/[£,\s]/g, '')
  const amount = raw === '' ? 0 : Number(raw)
  if (!Number.isFinite(amount) || amount < 0) redirect(back(id, { error: 'BAD_DEPOSIT' }))
  const { error } = await (await createClient()).rpc('set_order_deposit', { p_order_id: id, p_amount: Math.round(amount * 100) / 100 })
  if (error) redirect(back(id, { error: codeOf(error.message) }))
  revalidatePath('/admin/orders')
  redirect(back(id, { done: 'deposit' }))
}

export async function addNote(form: FormData) {
  const id = field(form, 'id')
  if (!UUID.test(id)) redirect('/admin/orders')
  if (await adminGuard()) redirect('/login')
  const { error } = await (await createClient()).rpc('add_order_note', { p_order_id: id, p_note: field(form, 'note') })
  if (error) redirect(back(id, { error: codeOf(error.message) }))
  redirect(back(id, { done: 'note' }))
}

export async function deleteTestOrder(form: FormData) {
  const id = field(form, 'id')
  if (!UUID.test(id)) redirect('/admin/orders')
  if (await adminGuard()) redirect('/login')
  if (field(form, 'confirm') !== 'DELETE') redirect(back(id, { error: 'TYPE_DELETE' }))
  const { data, error } = await (await createClient()).rpc('delete_test_order', { p_order_id: id })
  if (error) redirect(back(id, { error: codeOf(error.message) }))
  revalidatePath('/admin/orders')
  redirect(`/admin/orders?filter=test&deleted=${encodeURIComponent(String((data as { reference?: string } | null)?.reference ?? ''))}`)
}

// Editing an order and taking one by WhatsApp or phone -----------------------

const Line = z.object({
  itemId: z.string().max(64).nullable(),
  variantId: z.uuid(),
  materialId: z.uuid().nullable(),
  quantity: z.number().int().min(1).max(99),
  /** Staff may agree a price; blank means the catalogue price. */
  unitPrice: z.number().min(0).max(100000).nullable(),
  /** Staff may name the line (a custom size, a set made up for the customer); blank means the catalogue name. */
  customName: z.string().trim().max(120).nullable(),
})

const Customer = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30),
  email: z.union([z.literal(''), z.email().max(254)]),
  address: z.string().trim().min(5).max(400),
  postcode: z.string().trim().min(5).max(10),
  preferredDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  notes: z.string().trim().max(1000),
  deliveryCharge: z.number().min(0).max(10000),
  lines: z.array(Line).min(1).max(30),
})

const linePayload = (lines: z.infer<typeof Line>[]) =>
  lines.map((l) => ({
    ...(l.itemId ? { item_id: l.itemId } : {}),
    variant_id: l.variantId,
    material_id: l.materialId,
    quantity: l.quantity,
    ...(l.unitPrice !== null ? { unit_price: l.unitPrice.toFixed(2) } : {}),
    // Always sent, so clearing the name in an edit goes back to the catalogue name.
    custom_title: l.customName || null,
  }))

export type FormResult = { ok: true; id: string } | { ok: false; message: string }

const MESSAGES: Record<string, string> = {
  MISSING_NAME: 'Enter the customer’s name.',
  BAD_PHONE: 'Enter a UK phone number.',
  MISSING_ADDRESS: 'Enter the address.',
  INVALID_POSTCODE: 'Check the postcode.',
  BAD_DELIVERY_DATE: 'Check the delivery date.',
  DELIVERY_DATE_OUT_OF_RANGE: 'The delivery date must be between today and a year from now.',
  UNAVAILABLE_ITEMS: 'One of the products can’t be found.',
  UNAVAILABLE_MATERIAL: 'One of the fabrics can’t be found.',
  ORDER_CANCELLED: 'Cancelled orders can’t be edited.',
  NOT_AUTHORISED: 'Please sign in again.',
  UNKNOWN_VISIT: 'No visit or WhatsApp tap has that reference. Check it, or find the visit again.',
  BAD_VISIT_REFERENCE: 'That reference isn’t right. It looks like HW-V-261106-K7P2QX or HW-WA-261106-K7P2QX.',
  PURCHASE_SENT: 'Meta already has this order’s Purchase, so its visit can’t be changed now.',
  NOT_MANUAL: 'Only WhatsApp and phone orders are linked by hand; website orders know their visit.',
  NOTHING_TO_FIND: 'Enter a time, or the phone number or email the customer gave before.',
  BAD_TIME: 'Check the date and time.',
  BAD_WINDOW: 'Choose how far either side of the time to look.',
  BAD_DEPOSIT: 'Enter the deposit in pounds, like 100.',
  DEPOSIT_TOO_HIGH: 'The deposit can’t be more than the order’s total.',
  ENQUIRY_TAKEN: 'That WhatsApp tap is already linked to another order. One tap belongs to one order.',
  ORDER_HAS_ENQUIRY: 'This order already has a WhatsApp tap linked. Unlink it first if it was wrong.',
  OUTSIDE_WINDOW: 'That tap is more than 5 minutes from the first-contact time you gave.',
  NOTE_REQUIRED: 'Say how you know (a short note) before confirming.',
  NOT_ELIGIBLE: 'This order can’t use that link (see the reason shown).',
  NOT_FOUND: 'Unknown order.',
}

export async function saveOrderEdit(id: string, input: unknown): Promise<FormResult> {
  if (!UUID.test(id)) return { ok: false, message: 'Unknown order.' }
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const parsed = Customer.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Please check the highlighted details: name, a UK phone number, address and postcode are needed.' }
  const c = parsed.data
  if (!isUkPhone(c.phone)) return { ok: false, message: MESSAGES.BAD_PHONE! }
  const { error } = await (await createClient()).rpc('update_order_details', {
    p_order_id: id,
    p_input: {
      customer_name: c.name,
      customer_phone: formatUkPhone(c.phone),
      customer_email: c.email || null,
      shipping_address: c.address,
      postcode: c.postcode,
      special_instructions: c.notes || null,
      preferred_delivery_date: c.preferredDate || null,
      delivery_total: c.deliveryCharge,
      items: linePayload(c.lines),
    },
  })
  if (error?.message.includes('orders_deposit_within_total')) return { ok: false, message: 'The new total would be less than the deposit paid. Lower the deposit on the order page first.' }
  if (error) return { ok: false, message: MESSAGES[codeOf(error.message)] ?? `Couldn’t save: ${error.message}` }
  revalidatePath(`/admin/orders/${id}`)
  revalidatePath('/admin/orders')
  return { ok: true, id }
}

const Manual = Customer.extend({
  source: z.enum(['whatsapp', 'phone']),
  /** HW-WA (from the chat) or HW-V (a website visit found by staff); blank for neither. */
  reference: z.string().trim().max(40),
  /** Paid before delivery; the driver collects the rest. */
  deposit: z.number().min(0).max(100000),
  isTest: z.boolean(),
})

export async function createManualOrder(input: unknown): Promise<FormResult> {
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const parsed = Manual.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Please check the details: name, a UK phone number, address, postcode and at least one product are needed.' }
  const c = parsed.data
  if (!isUkPhone(c.phone)) return { ok: false, message: MESSAGES.BAD_PHONE! }
  const reference = c.reference.toUpperCase()
  const kind = referenceKind(reference)
  if (kind === 'invalid') return { ok: false, message: MESSAGES.BAD_VISIT_REFERENCE! }
  const { data, error } = await (await createClient()).rpc('place_manual_order', {
    p_input: {
      source: c.source,
      customer_name: c.name,
      customer_phone: formatUkPhone(c.phone),
      customer_email: c.email || null,
      shipping_address: c.address,
      postcode: c.postcode,
      preferred_delivery_date: c.preferredDate || null,
      special_instructions: c.notes || null,
      delivery_charge: c.deliveryCharge,
      whatsapp_reference: kind === 'whatsapp' ? reference : null,
      visit_reference: kind === 'visit' ? reference : null,
      deposit_paid: c.deposit.toFixed(2),
      is_test: c.isTest,
      test_reason: c.isTest ? 'marked by staff' : null,
      items: linePayload(c.lines),
    },
  })
  if (error) return { ok: false, message: MESSAGES[codeOf(error.message)] ?? `Couldn’t save: ${error.message}` }
  revalidatePath('/admin/orders')
  return { ok: true, id: String((data as { id: string }).id) }
}

// Finding the website visit behind a WhatsApp or phone order ---------------------

const Find = z.object({
  date: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  time: z.union([z.literal(''), z.string().regex(/^\d{2}:\d{2}$/)]),
  zone: z.enum(['uk', 'pk']),
  minutes: z.number().int().min(5).max(720),
  adsOnly: z.boolean(),
  includeTests: z.boolean(),
  contact: z.string().trim().max(254),
})

export type FindResult = { ok: true; visits: FoundVisit[] } | { ok: false; message: string }

/** Visits around a time (UK or Pakistan), or matched by the phone or email the customer gave before. */
export async function findVisits(input: unknown): Promise<FindResult> {
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const parsed = Find.safeParse(input)
  if (!parsed.success) return { ok: false, message: MESSAGES.BAD_TIME! }
  const f = parsed.data
  const { data, error } = await (await createClient()).rpc('find_visits', {
    p_input: { date: f.date, time: f.time, zone: f.zone, minutes: f.minutes, ads_only: f.adsOnly, include_tests: f.includeTests, contact: f.contact },
  })
  if (error) return { ok: false, message: MESSAGES[codeOf(error.message)] ?? `Couldn’t search: ${error.message}` }
  return { ok: true, visits: ((data as { visits?: FoundVisit[] } | null)?.visits ?? []) as FoundVisit[] }
}

/** Links a saved WhatsApp or phone order to a visit (HW-V or HW-WA); blank unlinks. */
export async function linkOrderVisit(id: string, raw: string): Promise<{ ok: boolean; message: string }> {
  if (!UUID.test(id)) return { ok: false, message: 'Unknown order.' }
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const reference = raw.trim().toUpperCase()
  if (referenceKind(reference) === 'invalid') return { ok: false, message: MESSAGES.BAD_VISIT_REFERENCE! }
  // Run 19B: a WhatsApp reference given by the customer is an exact match, recorded in the audit trail.
  const db = await createClient()
  const { data, error } =
    referenceKind(reference) === 'whatsapp'
      ? await db.rpc('link_whatsapp_enquiry', { p_order_id: id, p_reference: reference, p_method: 'exact_reference' })
      : await db.rpc('link_order_visit', { p_order_id: id, p_reference: reference })
  if (error) return { ok: false, message: MESSAGES[codeOf(error.message)] ?? `Couldn’t link it: ${error.message}` }
  revalidatePath(`/admin/orders/${id}`)
  const linked = data as { reference?: string | null; from_ad?: boolean } | null
  if (!reference) return { ok: true, message: 'Visit unlinked.' }
  return { ok: true, message: `Linked to visit ${linked?.reference ?? reference}${linked?.from_ad ? ' (from an ad)' : ''}.` }
}

// The review email, now -----------------------------------------------------------

/** Sends the review email straight away (it normally goes three days after delivery). */
export async function askForReview(id: string): Promise<{ ok: boolean; message: string }> {
  if (!UUID.test(id)) return { ok: false, message: 'Unknown order.' }
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  if (!SMTP_CONFIGURED) return { ok: false, message: 'Email isn’t set up yet (SMTP_PASSWORD), so nothing was sent.' }
  const { data, error } = await (await createClient()).rpc('admin_review_request', { p_order_id: id })
  if (error) {
    const code = codeOf(error.message)
    const words: Record<string, string> = { NOT_DELIVERED: 'Mark the order delivered first.', NO_EMAIL: 'There’s no email address on this order. Send the review link by WhatsApp instead.' }
    return { ok: false, message: words[code] ?? `Couldn’t send it: ${error.message}` }
  }
  const sent = await sendReviewRequest(data as unknown as ReviewRequestRow)
  revalidatePath(`/admin/orders/${id}`)
  return sent === 'sent' ? { ok: true, message: 'Review email sent.' } : { ok: false, message: 'The email didn’t send. See Status for email problems.' }
}

/** Emails the customer the same receipt (or, before delivery, the order summary) staff can print. */
export async function emailReceipt(id: string): Promise<{ ok: boolean; message: string }> {
  if (!UUID.test(id)) return { ok: false, message: 'Unknown order.' }
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const order = await getOrder(id)
  if (!order) return { ok: false, message: 'Unknown order.' }
  if (!order.customer_email) return { ok: false, message: 'There’s no email address on this order. Print the receipt instead.' }
  if (!SMTP_CONFIGURED) return { ok: false, message: 'Email isn’t set up yet (SMTP_PASSWORD), so nothing was sent.' }
  const email = receiptEmail({ ...toEmailData(order), offerSource: order.offer_source }, { status: order.status, deliveredAt: order.delivered_at, shop: shopContact() })
  const sent = await sendEmail({ kind: 'order_receipt_customer', to: order.customer_email, ...email, orderId: id, toCustomer: true })
  return sent === 'sent' ? { ok: true, message: `Sent to ${order.customer_email}.` } : { ok: false, message: 'The email didn’t send. See Status for email problems.' }
}

// WhatsApp first contact (Run 19B) ------------------------------------------------

export interface WaCandidate {
  reference: string
  created_at: string
  seconds_from_contact: number
  product_name: string | null
  page_context: string | null
  product_match: boolean
  taken_by_other: boolean
  linked_here: boolean
  has_consented_visit: boolean
}

const WaInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  zone: z.enum(['uk', 'pk']),
})

/** WhatsApp taps within 5 minutes either side of the supervisor's first-contact time. */
export async function findWhatsappCandidates(
  id: string,
  input: unknown,
): Promise<{ ok: true; firstContactAt: string; candidates: WaCandidate[] } | { ok: false; message: string }> {
  if (!UUID.test(id)) return { ok: false, message: 'Unknown order.' }
  const parsed = WaInput.safeParse(input)
  if (!parsed.success) return { ok: false, message: MESSAGES.BAD_TIME! }
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const { data, error } = await (await createClient()).rpc('whatsapp_candidates', { p_order_id: id, p_input: parsed.data })
  if (error) return { ok: false, message: MESSAGES[codeOf(error.message)] ?? `Couldn’t search: ${error.message}` }
  const d = data as unknown as { first_contact_at: string; candidates: WaCandidate[] }
  return { ok: true, firstContactAt: d.first_contact_at, candidates: d.candidates ?? [] }
}

/** Staff confirm one candidate. The database re-checks the 5-minute window and that nobody else has it. */
export async function linkWhatsappCandidate(id: string, reference: string, firstContactAt: string): Promise<{ ok: boolean; message: string }> {
  if (!UUID.test(id)) return { ok: false, message: 'Unknown order.' }
  if (referenceKind(reference) !== 'whatsapp' || Number.isNaN(Date.parse(firstContactAt))) return { ok: false, message: MESSAGES.BAD_VISIT_REFERENCE! }
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const { error } = await (await createClient()).rpc('link_whatsapp_enquiry', {
    p_order_id: id,
    p_reference: reference.toUpperCase(),
    p_method: 'first_contact_window',
    p_first_contact_at: firstContactAt,
  })
  if (error) return { ok: false, message: MESSAGES[codeOf(error.message)] ?? `Couldn’t link it: ${error.message}` }
  revalidatePath(`/admin/orders/${id}`)
  return { ok: true, message: `Linked ${reference.toUpperCase()} (staff-confirmed candidate).` }
}

/** Staff confirm the order's own consented visit when it has no timed touch (Run 19B, HW-100150 case). */
export async function confirmOwnVisit(id: string, note: string): Promise<{ ok: boolean; message: string }> {
  if (!UUID.test(id)) return { ok: false, message: 'Unknown order.' }
  if (await adminGuard()) return { ok: false, message: MESSAGES.NOT_AUTHORISED! }
  const { error } = await (await createClient()).rpc('confirm_own_visit', { p_order_id: id, p_note: note.slice(0, 300) })
  if (error) return { ok: false, message: MESSAGES[codeOf(error.message)] ?? `Couldn’t confirm: ${error.message}` }
  revalidatePath(`/admin/orders/${id}`)
  return { ok: true, message: 'Visit confirmed. The order’s source now shows that ad. Nothing was sent to Meta.' }
}

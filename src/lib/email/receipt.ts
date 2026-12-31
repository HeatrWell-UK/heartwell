// The customer's receipt: the same words on the page staff print and in the
// email they can send. Nothing says "paid" until the order is delivered.

import { formatPrice } from '@/lib/format'
import { POLICIES, PROMISES } from '@/config/promises'
import { toCollect, type OrderEmailData, type ShopContact, itemsTable, itemsText } from './order-emails'
import { C, emailFooterText, escapeHtml, firstName, h, layout, p, type RenderedEmail } from './layout'

export interface ReceiptWords {
  title: string
  paymentHeading: string
  /** Null for a cancelled order: nothing is due and nothing was taken. */
  amount: number | null
  paymentNote: string
  guarantee: string | null
}

const ukDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' })

/** "3 January 2027", in UK time. */
export function receiptDay(at: string | null | undefined): string | null {
  const d = at ? new Date(at) : null
  return d && !Number.isNaN(d.getTime()) ? ukDay.format(d) : null
}

/** The last day of the guarantee: the day before the same date, a year on from delivery. */
export function guaranteeEnds(deliveredAt: string): string | null {
  const d = new Date(deliveredAt)
  if (Number.isNaN(d.getTime())) return null
  const [y, m, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).split('-').map(Number)
  return ukDay.format(new Date(Date.UTC((y ?? 0) + POLICIES.guaranteeYears, (m ?? 1) - 1, (day ?? 1) - 1, 12)))
}

export function receiptWords(o: OrderEmailData, status: string, deliveredAt: string | null): ReceiptWords {
  const deposit = o.depositPaid ?? 0
  if (status === 'cancelled') {
    return { title: 'Cancelled order', paymentHeading: 'Order cancelled', amount: null, paymentNote: 'This order was cancelled, so nothing is due.', guarantee: null }
  }
  if (status === 'delivered') {
    const on = receiptDay(deliveredAt)
    const ends = deliveredAt ? guaranteeEnds(deliveredAt) : null
    return {
      title: 'Receipt',
      paymentHeading: 'Paid in full',
      amount: o.totalAmount,
      paymentNote:
        deposit > 0
          ? `${formatPrice(deposit)} paid before delivery and ${formatPrice(toCollect(o))} on delivery${on ? `, ${on}` : ''}. Nothing more to pay.`
          : `Paid on delivery${on ? `, ${on}` : ''}. Nothing more to pay.`,
      guarantee: on && ends ? `Your ${PROMISES.guarantee.short} runs from ${on} to ${ends}.` : `Your ${PROMISES.guarantee.short} runs for a year from delivery.`,
    }
  }
  return {
    title: 'Order summary',
    paymentHeading: 'To pay on delivery',
    amount: toCollect(o),
    paymentNote: `${deposit > 0 ? `${formatPrice(deposit)} is already paid and taken off. The rest is one` : 'One'} payment to the driver, in cash or by bank transfer, once it’s in your room.`,
    guarantee: `Your ${PROMISES.guarantee.short} starts on the day it’s delivered.`,
  }
}

export function receiptEmail(o: OrderEmailData, opts: { status: string; deliveredAt: string | null; shop: ShopContact }): RenderedEmail {
  const words = receiptWords(o, opts.status, opts.deliveredAt)
  const settled = opts.status === 'delivered'
  const subject = settled ? `Your Heartwell receipt, ${o.reference}` : `Your Heartwell order ${o.reference}: summary`
  const contact = `${opts.shop.phoneDisplay ? `Ring ${opts.shop.phoneDisplay} or email` : 'Email'} ${opts.shop.email}`
  const intro = `Hello ${firstName(o.customerName)}, here is ${settled ? 'your receipt' : 'a summary of your order'}. Please keep it for your records.`
  const ordered = receiptDay(o.placedAt)
  const body = [
    h(words.title),
    p(escapeHtml(intro)),
    p(`<strong>${escapeHtml(o.reference)}</strong>${ordered ? `, ordered ${escapeHtml(ordered)}` : ''}<br>${escapeHtml(o.customerName)}<br>${escapeHtml(o.shippingAddress)}<br>${escapeHtml(o.postcode)}`),
    itemsTable(o, false, settled ? 'paid' : opts.status === 'cancelled' ? 'none' : 'due'),
    p(`<strong>${escapeHtml(words.paymentHeading)}${words.amount === null ? '' : `: ${formatPrice(words.amount)}`}</strong><br>${escapeHtml(words.paymentNote)}`),
    words.guarantee ? p(escapeHtml(words.guarantee)) : '',
    p(`Questions? ${escapeHtml(contact)}.`, `font-size:15px;color:${C.slate}`),
  ].join('')
  const text = [
    words.title,
    '',
    intro,
    '',
    `${o.reference}${ordered ? `, ordered ${ordered}` : ''}`,
    `${o.customerName}, ${o.shippingAddress}, ${o.postcode}`,
    '',
    itemsText(o, false, settled ? 'paid' : opts.status === 'cancelled' ? 'none' : 'due'),
    '',
    `${words.paymentHeading}${words.amount === null ? '' : `: ${formatPrice(words.amount)}`}. ${words.paymentNote}`,
    ...(words.guarantee ? ['', words.guarantee] : []),
    '',
    `Questions? ${contact}.`,
    '',
    emailFooterText(),
  ].join('\n')
  return { subject, html: layout(subject, body, words.paymentNote), text }
}

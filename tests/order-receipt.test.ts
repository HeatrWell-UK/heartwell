import { describe, expect, it } from 'vitest'
import type { OrderEmailData } from '@/lib/email/order-emails'
import { customerStatusEmail } from '@/lib/email/order-emails'
import { guaranteeEnds, receiptEmail, receiptWords } from '@/lib/email/receipt'

const shop = { email: 'shop@example.test', phoneDisplay: null, whatsAppHref: null }
const order = (over: Partial<OrderEmailData> = {}): OrderEmailData => ({
  id: 'x', reference: 'HW-1', isTest: false, customerName: 'Ada <b>Test</b>', customerEmail: 'ada@example.test', customerPhone: '07700900123',
  shippingAddress: '1 Lab Street', postcode: 'LS1 1AA', preferredDate: null, notes: null, hasMadeToOrder: false,
  items: [{ title: 'Oakland', option: 'Grey', sku: 'OAK', quantity: 1, unitPrice: 799 }],
  itemsSubtotal: 799, discountAmount: 50, promotionCode: 'X', delivery: { label: 'Delivery', amount: 0 }, extras: [], deliveryTotal: 0, totalAmount: 749,
  placedAt: '2026-12-01T10:00:00Z', ...over,
})

describe('the receipt', () => {
  it('says paid only once the order is delivered', () => {
    expect(receiptWords(order(), 'confirmed', null)).toMatchObject({ title: 'Order summary', paymentHeading: 'To pay on delivery', amount: 749 })
    const done = receiptWords(order(), 'delivered', '2026-12-20T12:00:00Z')
    expect(done).toMatchObject({ title: 'Receipt', paymentHeading: 'Paid in full', amount: 749 })
    expect(done.guarantee).toContain('20 December 2026 to 19 December 2027')
    expect(receiptWords(order(), 'cancelled', null).amount).toBeNull()
  })

  it('counts a deposit once, and never tells someone who paid one that there is no deposit', () => {
    const o = order({ depositPaid: 100 })
    expect(receiptWords(o, 'confirmed', null).amount).toBe(649)
    expect(receiptWords(o, 'delivered', '2026-12-20T12:00:00Z').paymentNote).toContain('£100 paid before delivery and £649 on delivery')
    const mail = receiptEmail(o, { status: 'confirmed', deliveredAt: null, shop })
    expect(mail.text).not.toMatch(/no deposit/i)
    expect(mail.html).not.toMatch(/no deposit/i)
  })

  it('escapes what the customer typed', () => {
    const mail = receiptEmail(order(), { status: 'delivered', deliveredAt: '2026-12-20T12:00:00Z', shop })
    expect(mail.html).not.toContain('<b>Test</b>')
    expect(mail.subject).toBe('Your Heartwell receipt, HW-1')
  })

  it('never asks a customer whose sofa has arrived to pay on delivery', () => {
    const mail = customerStatusEmail(order(), 'delivered', { trackUrl: 'https://x.test', shop })
    expect(mail.text).toContain('Paid in full: £749')
    expect(mail.text).not.toContain('To pay on delivery')
    expect(mail.html).not.toContain('To pay on delivery')
  })

  it('ends the guarantee the day before the anniversary, in UK time', () => {
    expect(guaranteeEnds('2026-06-30T23:30:00Z')).toBe('30 June 2027')
    expect(guaranteeEnds('nonsense')).toBeNull()
  })
})

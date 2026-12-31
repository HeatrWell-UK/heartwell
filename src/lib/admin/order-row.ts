// One order as the shared list row shows it (components/admin/kit/OrderRows). Pure.
import type { OrderRow } from '@/components/admin/kit/OrderRows'
import { floorName } from '@/lib/delivery/pricing'
import { formatPrice } from '@/lib/format'
import { orderDeliveryDay } from './delivery-day'
import type { ListedOrder } from './load-orders'
import { dualTime, isStatus, STATUS_LABEL, whatsAppTo } from './orders'

const OPEN = ['pending_cod', 'confirmed', 'processing', 'shipped']

export function orderRow(o: ListedOrder): OrderRow {
  const deposit = Number(o.deposit_paid)
  return {
    id: o.id,
    code: o.reference ?? o.id.slice(0, 8),
    status: o.status,
    statusLabel: isStatus(o.status) ? STATUS_LABEL[o.status] : o.status,
    held: o.held_at ? (o.hold_reason ?? 'On hold') : null,
    placed: dualTime(o.created_at),
    customer: o.customer_name,
    phone: { text: o.customer_phone, href: `tel:${o.customer_phone.replace(/\s+/g, '')}` },
    // The address usually ends with its postcode already.
    place: o.shipping_address.replace(/\s/g, '').toUpperCase().includes(o.postcode.replace(/\s/g, '').toUpperCase()) ? o.shipping_address : `${o.shipping_address}, ${o.postcode}`,
    items: [...o.order_items]
      .sort((a, b) => a.position - b.position)
      .map((i) => ({
        key: i.id,
        quantity: i.quantity,
        title: i.custom_title ?? i.title,
        finish: i.material_name ? [i.material_name, i.material_collection].filter(Boolean).join(', ') : i.colour_name,
        code: i.material_code ?? i.sku,
        chosen: Boolean(i.material_name),
      })),
    extras: [
      o.delivery_floor > 0 && `Upstairs: ${floorName(o.delivery_floor)}, ${o.delivery_has_lift ? 'lift' : 'no lift'}`,
      o.wants_assembly && 'Assembly',
      o.wants_removal && `Take old sofa${o.removal_seats ? ` (${o.removal_seats} seats)` : ''}`,
    ].filter((x): x is string => Boolean(x)),
    note: o.special_instructions?.trim() || null,
    delivery: orderDeliveryDay(o),
    total: formatPrice(o.total_amount),
    deposit: deposit > 0 ? formatPrice(deposit) : null,
    balance: deposit > 0 && OPEN.includes(o.status) ? formatPrice(Math.max(0, Number(o.total_amount) - deposit)) : null,
    // Opens the chat; the ready-written message for each stage is on the order's page.
    whatsapp: whatsAppTo(o.customer_phone),
  }
}

// Home's "Needs doing" list: the Workstation's open jobs, one line per kind,
// most urgent first, each opening the Workstation filtered to it. Pure.

import type { WorkItem, WorkKind } from './workstation'

export interface HomeTask { key: string; tone: 'urgent' | 'attention' | 'info'; title: string; detail: string; href: string }

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`

const LINES: [WorkKind, HomeTask['tone'], (n: number) => string, string][] = [
  ['new_order', 'urgent', (n) => `${many(n, 'new order', 'new orders')} in the last 2 hours`, 'Send their details on WhatsApp now, while they still have the shop open.'],
  ['send_purchase', 'urgent', (n) => `${many(n, 'verified sale is', 'verified sales are')} ready to send`, 'Meta refuses a purchase more than 7 days old.'],
  ['verify', 'attention', (n) => `${many(n, 'confirmed order needs', 'confirmed orders need')} a staff check`, 'Speak to the customer, then press Verify on the order.'],
  ['awaiting_customer', 'attention', (n) => `${many(n, 'order is', 'orders are')} waiting for the customer to confirm`, 'Message them their confirm link, or put the order on hold.'],
  ['overdue_delivery', 'attention', (n) => `${many(n, 'order is', 'orders are')} past the day the customer asked for`, 'Mark it delivered if it went, or agree a new day.'],
  ['deliver_soon', 'attention', (n) => `${many(n, 'delivery', 'deliveries')} in the next 7 days`, 'Book the van and ring the day before.'],
  ['stale_hold', 'info', (n) => `${many(n, 'order has', 'orders have')} been on hold for over a week`, 'Ring once more, then rebook or cancel.'],
  ['signal_failed', 'info', (n) => `${many(n, 'purchase signal', 'purchase signals')} failed`, 'Check the order before anything is sent again.'],
  ['delivered_signal', 'info', (n) => `${many(n, 'delivery signal', 'delivery signals')} to review`, 'Open the order to see why it is waiting.'],
  ['source_review', 'info', (n) => `${many(n, 'order needs', 'orders need')} a source review`, 'Ask how they found the shop and record it. Unknown is allowed.'],
]

/** `groupUrgent`: a kind with an item in the urgent group (a deadline close by) moves up to Do today. */
export function homeTasks(items: WorkItem[]): HomeTask[] {
  const rank = { urgent: 0, attention: 1, info: 2 }
  return LINES.flatMap(([kind, tone, title, detail]) => {
    const list = items.filter((i) => i.kind === kind && i.group !== 'done')
    if (list.length === 0) return []
    return [{ key: kind, tone: list.some((i) => i.group === 'urgent') ? ('urgent' as const) : tone, title: title(list.length), detail, href: `/admin/workstation?type=${kind}` }]
  }).sort((a, b) => rank[a.tone] - rank[b.tone])
}

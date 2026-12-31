// The orders on screen as a CSV: the same filter and search as the list, up to
// 2,000 of them, newest first. For the owner's own records, so it holds names,
// phones and addresses: admins only, never cached. A cell that starts like a
// formula is prefixed so a spreadsheet shows it as text.
import { NextResponse } from 'next/server'
import { getAdmin } from '@/lib/auth/admin'
import { listOrders } from '@/lib/admin/load-orders'
import { orderRow } from '@/lib/admin/order-row'
import { isFilter } from '@/lib/admin/orders'

export const dynamic = 'force-dynamic'
const cell = (v: unknown) => `"${String(v ?? '').replace(/^(?=[=+@\t\r-])/, "'").replace(/"/g, '""')}"`
const day = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'short', timeStyle: 'short' }) : '')

export async function GET(request: Request) {
  if (!(await getAdmin())) return new NextResponse(null, { status: 403 })
  const sp = new URL(request.url).searchParams
  const q = (sp.get('q') ?? '').slice(0, 60)
  const asked = sp.get('filter') ?? undefined
  const filter = isFilter(asked) ? asked : q ? 'all' : 'attention'
  const found = await listOrders({ filter, q, page: 1, all: true }).catch(() => null)
  if (!found) return NextResponse.json({ error: 'The orders could not be read.' }, { status: 502 })
  const head = ['Order', 'Status', 'Placed (UK)', 'Taken by', 'Customer', 'Phone', 'Email', 'Address', 'Items', 'Total', 'Deposit', 'To collect', 'Preferred day', 'Confirmed (UK)', 'Delivered (UK)', 'Test']
  const rows = found.orders.map((o) => {
    const row = orderRow(o)
    const total = Number(o.total_amount)
    const deposit = Number(o.deposit_paid)
    return [
      row.code, o.held_at ? `${row.statusLabel} (on hold)` : row.statusLabel, day(o.created_at), o.source, o.customer_name, o.customer_phone, o.customer_email, row.place,
      row.items.map((i) => `${i.quantity} x ${i.title}`).join('; '), total.toFixed(2), deposit.toFixed(2),
      ['delivered', 'cancelled'].includes(o.status) ? '0.00' : Math.max(0, total - deposit).toFixed(2), o.preferred_delivery_date, day(o.confirmed_at), day(o.delivered_at), o.is_test ? 'Test' : '',
    ]
  })
  const csv = `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`
  return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="orders-${filter}-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'private, no-store' } })
}

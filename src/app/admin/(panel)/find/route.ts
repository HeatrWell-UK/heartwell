// The admin's one search box: orders by reference, name, phone, postcode or
// email (the same search the list uses) and products by name or SKU.
import { NextResponse } from 'next/server'
import { getAdmin } from '@/lib/auth/admin'
import { listOrders } from '@/lib/admin/load-orders'
import { isStatus, STATUS_LABEL } from '@/lib/admin/orders'
import { formatPrice } from '@/lib/format'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!(await getAdmin())) return new NextResponse(null, { status: 403 })
  const q = (new URL(request.url).searchParams.get('q') ?? '').replace(/[^A-Za-z0-9@.+\- ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (q.length < 2) return NextResponse.json({ orders: [], products: [] })
  const db = await createClient()
  const like = `%${q}%`
  const [orders, byTitle, bySku] = await Promise.all([
    listOrders({ filter: 'all', q, page: 1 }).catch(() => null),
    db.from('products').select('id, title, base_price, is_active').ilike('title', like).order('title').limit(5),
    db.from('product_variants').select('sku, product:products!inner(id, title, base_price, is_active)').ilike('sku', like).limit(5),
  ])
  if (!orders || byTitle.error || bySku.error) return NextResponse.json({ error: 'The search did not answer.' }, { status: 502 })
  const products = new Map([...bySku.data.map((v) => v.product), ...byTitle.data].map((p) => [p.id, p]))
  return NextResponse.json(
    {
      orders: orders.orders.slice(0, 6).map((o) => ({ href: `/admin/orders/${o.id}`, title: `${o.reference} · ${o.customer_name}`, note: `${o.held_at ? 'On hold' : isStatus(o.status) ? STATUS_LABEL[o.status] : o.status} · ${formatPrice(o.total_amount)}`, icon: 'orders' })),
      products: [...products.values()].slice(0, 5).map((p) => ({ href: `/admin/catalogue/${p.id}`, title: p.title, note: `${formatPrice(p.base_price)}${p.is_active ? '' : ' · Hidden'}`, icon: 'products' })),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}

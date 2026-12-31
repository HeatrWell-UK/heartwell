import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { fabricLabel } from '@/lib/product/helpers'
import { unitPrice } from '@/lib/catalogue/pricing'
import { NEEDS_ATTENTION, searchFilter, type FilterKey } from './orders'

// Orders for the admin, read with the signed-in admin's session: row level
// security lets admins read orders; every change goes through a database
// function that checks is_admin() again.

export const PER_PAGE = 20

const LIST_FIELDS = `id, reference, status, source, is_test, created_at, confirmed_at, delivered_at, customer_name, customer_phone, customer_email,
  shipping_address, postcode, special_instructions, total_amount, deposit_paid, has_made_to_order, preferred_delivery_date, whatsapp_reference,
  held_at, hold_reason, staff_verified_at, delivery_floor, delivery_has_lift, wants_assembly, wants_removal, removal_seats,
  order_items(id, position, quantity, title, custom_title, sku, colour_name, material_code, material_name, material_collection)`

/** One page of the list, or with `all` the first 2,000 for the CSV: the same filter and search either way. */
export async function listOrders({ filter, q, page, all = false }: { filter: FilterKey; q: string; page: number; all?: boolean }) {
  const supabase = await createClient()
  let query = supabase.from('orders').select(LIST_FIELDS, { count: 'exact' })
  if (filter === 'attention') query = query.in('status', NEEDS_ATTENTION).eq('is_test', false)
  else if (filter === 'unscheduled') query = query.eq('status', 'confirmed').is('preferred_delivery_date', null).eq('is_test', false)
  else if (filter === 'deposits') query = query.in('status', ['pending_cod', 'confirmed', 'processing', 'shipped']).gt('deposit_paid', 0).eq('is_test', false)
  else if (filter === 'test') query = query.eq('is_test', true)
  else if (filter === 'hold') query = query.not('held_at', 'is', null).eq('is_test', false)
  // Run 25: confirmed (or delivered) real orders that no staff member has verified yet.
  else if (filter === 'verify') query = query.in('status', ['confirmed', 'delivered']).is('staff_verified_at', null).is('held_at', null).eq('is_test', false)
  else if (filter !== 'all') query = query.eq('status', filter).eq('is_test', false)
  else query = query.eq('is_test', false)
  const search = searchFilter(q)
  if (search) query = query.or(search)
  const size = all ? 2000 : PER_PAGE
  const from = (page - 1) * size
  const { data, error, count } = await query.order('created_at', { ascending: filter === 'unscheduled' }).order('id').range(from, from + size - 1)
  if (error) throw new Error(`Orders: ${error.message}`)
  return { orders: data, total: count ?? 0 }
}

/** The workload: counts per status (real orders only) and what's still to collect. */
export async function orderOverview() {
  const supabase = await createClient()
  const { data, error } = await supabase.from('orders').select('status, is_test, total_amount, deposit_paid, preferred_delivery_date, held_at, staff_verified_at').limit(10000)
  if (error) throw new Error(`Orders: ${error.message}`)
  const real = data.filter((o) => !o.is_test)
  const counts: Record<string, number> = {}
  for (const o of real) counts[o.status] = (counts[o.status] ?? 0) + 1
  const open = real.filter((o) => ['pending_cod', 'confirmed', 'processing', 'shipped'].includes(o.status))
  return {
    counts,
    all: real.length,
    test: data.length - real.length,
    held: real.filter((o) => o.held_at).length,
    toVerify: real.filter((o) => ['confirmed', 'delivered'].includes(o.status) && !o.staff_verified_at && !o.held_at).length,
    confirmedWithDate: real.filter((o) => o.status === 'confirmed' && o.preferred_delivery_date).length,
    attention: NEEDS_ATTENTION.reduce((n, s) => n + (counts[s] ?? 0), 0),
    deposits: open.filter((o) => Number(o.deposit_paid) > 0).length,
    unscheduled: real.filter((o) => o.status === 'confirmed' && !o.preferred_delivery_date).length,
    openDeposits: open.reduce((sum, order) => sum + Number(order.deposit_paid ?? 0), 0),
    openValue: open.reduce((sum, order) => sum + Math.max(0, Number(order.total_amount) - Number(order.deposit_paid ?? 0)), 0),
  }
}

export async function getOrder(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('orders')
    .select(
      `*, order_items(id, position, variant_id, material_id, quantity, unit_price, title, custom_title, sku, colour_name, material_code, material_name, material_collection, customisation),
       order_events(id, at, kind, from_status, to_status, note, actor)`,
    )
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`Order ${id}: ${error.message}`)
  if (!data) return null
  return {
    ...data,
    order_items: [...data.order_items].sort((a, b) => a.position - b.position),
    order_events: [...data.order_events].sort((a, b) => a.at.localeCompare(b.at)),
  }
}

export type ListedOrder = Awaited<ReturnType<typeof listOrders>>['orders'][number]

export type AdminOrder = NonNullable<Awaited<ReturnType<typeof getOrder>>>

export const lineOption = (i: Pick<AdminOrder['order_items'][number], 'material_name' | 'material_collection' | 'material_code' | 'colour_name'>) =>
  i.material_name ? [i.material_name, i.material_collection].filter(Boolean).join(', ') + (i.material_code ? ` (${i.material_code})` : '') : i.colour_name

export interface PickerVariant {
  id: string
  label: string
  /** The product's name as an order line gets it. */
  title: string
  price: number
  madeToOrder: boolean
}
export interface PickerFabric {
  id: string
  label: string
}

/** Everything live, for taking an order by WhatsApp or phone and for editing lines. */
export async function orderPickers(): Promise<{ variants: PickerVariant[]; fabrics: PickerFabric[] }> {
  const supabase = await createClient()
  const [variants, fabrics] = await Promise.all([
    supabase.from('product_variants').select('id, sku, colour_name, price_adjustment, is_active, product:products!inner(title, base_price, made_to_order, is_active)').eq('is_active', true),
    supabase.from('materials').select('id, code, name, is_active, collection:material_collections(name, surcharge)').eq('is_active', true).order('sort'),
  ])
  if (variants.error) throw new Error(`Variants: ${variants.error.message}`)
  if (fabrics.error) throw new Error(`Fabrics: ${fabrics.error.message}`)
  const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? (x[0] ?? null) : x)
  return {
    variants: variants.data
      .flatMap((v) => {
        const p = one(v.product)
        if (!p?.is_active) return []
        return [{ id: v.id, label: `${p.title} · ${v.colour_name ?? 'as shown'} · ${v.sku}`, title: p.title, price: unitPrice(p.base_price, v.price_adjustment), madeToOrder: p.made_to_order }]
      })
      .sort((a, b) => a.label.localeCompare(b.label)),
    fabrics: fabrics.data.map((m) => {
      const c = one(m.collection)
      return { id: m.id, label: fabricLabel(m.name, c?.name ?? 'Fabric', m.code) }
    }),
  }
}

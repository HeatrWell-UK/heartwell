import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { todaySince } from './today'
import { workstationItems, type WorkItem, type WsOrder } from './workstation'

/**
 * Every open job from the last 60 days, read with the admin's own session. The
 * Workstation, Home and the counts beside the menu all use this, so they can't
 * disagree. A failed read throws rather than showing a silent zero.
 */
export async function loadWorkstation(): Promise<{ items: WorkItem[]; orders: WsOrder[] }> {
  const db = await createClient()
  const since = todaySince()
  const [orders, signals, contacts, samples, baskets] = await Promise.all([
    db
      .from('orders')
      .select('id, reference, customer_name, status, created_at, confirmed_at, confirmed_by, staff_verified_at, held_at, hold_reason, preferred_delivery_date, total_amount, is_test, fbclid, gclid, gbraid, wbraid, utm_source, manual_acquisition_source')
      .eq('is_test', false)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .range(0, 1999),
    db.from('conversion_outbox').select('order_id, event_name, status, sent_at, skip_reason').eq('platform', 'meta').gte('created_at', since).range(0, 3999),
    db.from('contact_messages').select('id, created_at, topic').eq('status', 'new').eq('is_test', false).range(0, 499),
    db.from('sample_requests').select('id, created_at').eq('status', 'pending').eq('is_test', false).range(0, 499),
    db.from('basket_reminder_leads').select('id, created_at').eq('status', 'active').eq('is_test', false).is('reminder_sent_at', null).range(0, 499),
  ])
  const failed = [orders, signals, contacts, samples, baskets].find((r) => r.error)
  if (failed?.error) throw new Error(`Workstation: ${failed.error.message}`)

  const rows: WsOrder[] = (orders.data ?? []).map((o) => ({
    ...o,
    total_amount: Number(o.total_amount),
    has_source: Boolean(o.fbclid || o.gclid || o.gbraid || o.wbraid || o.utm_source || o.manual_acquisition_source),
  }))
  const items = workstationItems({
    orders: rows,
    signals: signals.data ?? [],
    leads: [
      ...(contacts.data ?? []).map((c) => ({ id: c.id, kind: 'contact_message' as const, created_at: c.created_at, label: `Contact: ${c.topic ?? 'message'}` })),
      ...(samples.data ?? []).map((s) => ({ id: s.id, kind: 'sample_request' as const, created_at: s.created_at, label: 'Fabric samples' })),
      ...(baskets.data ?? []).map((b) => ({ id: b.id, kind: 'basket_reminder' as const, created_at: b.created_at, label: 'Basket reminder' })),
    ],
  })
  return { items, orders: rows }
}

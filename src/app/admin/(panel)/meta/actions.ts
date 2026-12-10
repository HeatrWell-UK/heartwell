'use server'

import { revalidatePath } from 'next/cache'
import { adminGuard } from '@/lib/auth/admin'
import { createClient } from '@/lib/supabase/server'
import { BATCH_CAP, type SelectedResult, type SendKind } from '@/lib/admin/conversions'

export type SendSelectedResult = { ok: true; result: SelectedResult } | { ok: false; message: string }

const KINDS: SendKind[] = ['purchase', 'delivered', 'ga4', 'all']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const friendly = (m: string) =>
  m.startsWith('NOT_AUTHORISED') ? 'Please sign in again.' : m.startsWith('BAD_SELECTION') ? `Choose between 1 and ${BATCH_CAP} events.` : `Couldn’t send: ${m}`

/**
 * Run 19B: queue exactly the events staff saw and confirmed (at most 25). The
 * database re-checks each id (staff verification, consent, hold, test,
 * cancellation, age, already sending) and never adds an id that wasn't sent.
 */
export async function sendSelected(kind: string, ids: string[]): Promise<SendSelectedResult> {
  if (!KINDS.includes(kind as SendKind)) return { ok: false, message: 'Unknown kind.' }
  const clean = [...new Set(ids)].filter((i) => UUID.test(i))
  if (clean.length === 0 || clean.length > BATCH_CAP) return { ok: false, message: `Choose between 1 and ${BATCH_CAP} events.` }
  if (await adminGuard()) return { ok: false, message: 'Please sign in again.' }
  const { data, error } = await (await createClient()).rpc('admin_send_selected', { p_kind: kind, p_ids: clean })
  if (error) return { ok: false, message: friendly(error.message) }
  revalidatePath('/admin/meta')
  revalidatePath('/admin/tracking')
  return { ok: true, result: data as unknown as SelectedResult }
}

/** Recreate a missing queue row with the order's original event id (held for staff). */
export async function requeueMissing(form: FormData): Promise<void> {
  if (await adminGuard()) return
  const orderId = String(form.get('order_id') ?? '')
  const platform = String(form.get('platform') ?? '')
  const event = String(form.get('event') ?? '')
  if (!UUID.test(orderId) || !['meta', 'ga4'].includes(platform) || !['Purchase', 'purchase', 'OrderDelivered'].includes(event)) return
  const { error } = await (await createClient()).rpc('admin_requeue_missing', { p_order_id: orderId, p_platform: platform, p_event: event })
  if (error) console.error('requeue refused', error.message)
  revalidatePath('/admin/meta')
}

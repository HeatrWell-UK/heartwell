'use server'

import { revalidatePath } from 'next/cache'
import { adminGuard } from '@/lib/auth/admin'
import { createClient } from '@/lib/supabase/server'
import type { SendKind, SendResult } from '@/lib/admin/conversions'

export type SendEligibleResult = { ok: true; result: SendResult } | { ok: false; message: string }

const KINDS: SendKind[] = ['purchase', 'delivered', 'ga4', 'all']

/**
 * Run 19: queue every eligible conversion of one kind. The database re-checks
 * each row under a lock (staff verification, consent, hold, test, cancellation,
 * age) and moves only held rows to the sender, which checks again before sending.
 */
export async function sendEligible(kind: string): Promise<SendEligibleResult> {
  if (!KINDS.includes(kind as SendKind)) return { ok: false, message: 'Unknown kind.' }
  if (await adminGuard()) return { ok: false, message: 'Please sign in again.' }
  const { data, error } = await (await createClient()).rpc('admin_send_eligible', { p_kind: kind })
  if (error) return { ok: false, message: error.message.startsWith('NOT_AUTHORISED') ? 'Please sign in again.' : `Couldn’t send: ${error.message}` }
  revalidatePath('/admin/meta')
  revalidatePath('/admin/tracking')
  return { ok: true, result: data as unknown as SendResult }
}

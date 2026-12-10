// Run 19C: records that a customer switched advertising or Analytics measurement off,
// so a conversion already queued for their order is not sent afterwards. Keyed only by
// IDs the browser held under the earlier grant (our random ad-visitor ID; the GA client
// ID from _ga). The browser's own consent cookie must already say "off" for that purpose,
// so a stale retry after the customer switched it back on is ignored. Answers
// { ok: true } once every item is recorded or ignored; the browser keeps the rest.

import { cookies } from 'next/headers'
import { z } from 'zod'
import { CONSENT_COOKIE } from '@/config/tracking'
import { clientIp, rateLimit } from '@/lib/http/rate-limit'
import { parseConsent } from '@/lib/tracking/consent'
import { ga4ClientIdFromCookie } from '@/lib/tracking/ga4-event'
import { createAdminClient, SUPABASE_SECRET_CONFIGURED } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

const Item = z.object({
  purpose: z.enum(['ads', 'analytics']),
  visitorId: z.uuid().optional(),
  ga: z.string().max(100).optional(),
  choiceAt: z.number().int().min(1_700_000_000).max(9_999_999_999),
})
const Body = z.object({ items: z.array(Item).min(1).max(10) })

export async function POST(request: Request) {
  if (!SUPABASE_SECRET_CONFIGURED) return Response.json({ ok: false }, { status: 503 })
  if (!rateLimit(`withdraw:${await clientIp()}`, 30, 60_000)) return Response.json({ ok: false }, { status: 429 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ ok: true, recorded: 0 })
  const consent = parseConsent((await cookies()).get(CONSENT_COOKIE)?.value)
  const db = createAdminClient()
  let recorded = 0
  for (const item of parsed.data.items) {
    // Switched back on since: the customer's current choice wins.
    if (item.purpose === 'ads' && consent.marketing) continue
    if (item.purpose === 'analytics' && consent.analytics) continue
    const visitor = item.purpose === 'ads' ? (item.visitorId ?? null) : null
    const ga = item.purpose === 'analytics' ? ga4ClientIdFromCookie(item.ga) : null
    if (!visitor && !ga) continue
    const { error } = await db.rpc('record_consent_withdrawal', {
      p_purpose: item.purpose,
      p_visitor_id: visitor as string,
      p_ga_client_id: ga as string,
      p_choice_at: new Date(item.choiceAt * 1000).toISOString(),
    })
    if (error) {
      console.error('consent withdrawal not recorded', item.purpose, error.message)
      return Response.json({ ok: false }, { status: 500 })
    }
    recorded++
  }
  return Response.json({ ok: true, recorded })
}

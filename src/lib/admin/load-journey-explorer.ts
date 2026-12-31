import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { explorerFilter, filterEvents, justAfter, type EventRow } from './journey-explorer'
import { periodFrom } from './period'

const PAGE = 1000 // the database function's own ceiling per call
const MOST = 5000

/** The newest events in the period, up to 5,000, read with the admin's own session (the function refuses anyone else). */
export async function loadJourneyEvents(params: Record<string, string | string[] | undefined>) {
  const period = periodFrom(params)
  const filter = explorerFilter(params)
  const db = await createClient()
  const rows: EventRow[] = []
  let to = period.to
  let more = true
  while (more && rows.length < MOST) {
    const { data, error } = await db.rpc('admin_journey_explorer', { p_from: period.from, p_to: to, p_event: filter.event ?? undefined, p_limit: PAGE })
    if (error) throw new Error(`Event explorer: ${error.message}`)
    const batch = (data ?? []) as unknown as EventRow[]
    more = batch.length === PAGE
    const oldest = batch.at(-1)?.created_at
    // Events saved together share a time: leave the oldest group for the next read, so none is cut in half.
    const whole = more ? batch.filter((r) => r.created_at !== oldest) : batch
    if (more && whole.length === 0) {
      rows.push(...batch)
      break
    }
    rows.push(...whole)
    if (oldest) to = justAfter(oldest)
  }
  return { period, filter, read: rows.length, limited: more, rows: filterEvents(rows, filter, period.device, period.source) }
}

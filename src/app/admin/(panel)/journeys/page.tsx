import type { Metadata } from 'next'
import Link from 'next/link'
import { DailyBars, Funnel, KeyTable, PeriodChips, Section, Stat, type FunnelStep } from '@/components/admin/Reports'
import { periodFrom, periodHref, pct } from '@/lib/admin/period'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/admin/kit/ui'

export const metadata: Metadata = { title: 'Journeys' }
export const dynamic = 'force-dynamic'

// Admin → Journeys (Run 3): how visits move through the shop, from the
// consented journey events (admin_journey_daily): an ordered funnel of distinct
// sessions, phones against computers, sources, the daily trend, delivery
// checks, the fields that fail and where visits stop. Codes only; the event
// explorer (journeys/explorer) shows the rows behind it. Recording began with Run 3, so early periods are thin.

interface FunnelData {
  sessions: number
  steps: FunnelStep[]
  whatsapp_sessions: number
  saved_any_path: number
}
interface Daily {
  funnel: FunnelData
  prior: FunnelData
  by_device: { device: string; funnel: FunnelData }[]
  by_source: { source: string; funnel: FunnelData }[]
  daily: { day: string; sessions: number; basket: number; checkout: number; saved: number }[]
  delivery_checks: { outcome: string; checks: number; sessions: number }[]
  errors: { field: string; error: string; events: number; sessions: number }[]
  exits: { page_type: string; last_event: string; sessions: number }[]
  coverage: { observed_since: string | null; events: number }
}
const OUTCOME_WORDS: Record<string, string> = { covered: 'Free delivery area', charged: 'Delivery charge area', not_covered: 'Ask us (quote / depends)', invalid: 'Not a postcode' }

export default async function JourneysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const period = periodFrom(params)
  const db = await createClient()
  const daily = await db.rpc('admin_journey_daily', { p_from: period.from, p_to: period.to, p_device: period.device ?? undefined, p_source: period.source ?? undefined })
  if (daily.error) throw new Error(`Journeys: ${daily.error.message}`)
  const d = daily.data as unknown as Daily
  const f = d.funnel
  const saved = f.steps.at(-1)?.sessions ?? 0
  const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

  return (
    <div className="adm-stack">
      <PageHeader title="Journeys" intro={<>How visits move through the shop, from visitors who allowed statistics. Each step counts distinct visits that reached it and every step before. Codes only: never what anyone typed. Recording started {d.coverage.observed_since ? when(d.coverage.observed_since) : 'with Run 3 (no events yet)'}, so compare like periods and don’t read early numbers as trends.</>} actions={<Link href={periodHref('/admin/journeys/explorer', period, {})} className="adm-btn">Event explorer</Link>} />
      <PeriodChips base="/admin/journeys" period={period} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Visits" value={f.sessions} note={`before: ${d.prior.sessions}`} />
        <Stat label="Order saved (in order)" value={saved} note={`${pct(saved, f.sessions)} of visits`} />
        <Stat label="Order saved (any path)" value={f.saved_any_path} />
        <Stat label="Tapped WhatsApp" value={f.whatsapp_sessions} />
      </div>

      <Section title="Funnel" intro="Grey numbers are the same length of time just before this period.">
        <Funnel steps={f.steps} prior={d.prior.steps} />
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        {d.by_device.map((x) => (
          <Section key={x.device} title={`Device: ${x.device}`}>
            <Funnel steps={x.funnel.steps} />
          </Section>
        ))}
      </div>

      <Section title="By source" intro="Last touch of the visit. Unattributed: no advertising permission, so the visit's source isn't known.">
        <KeyTable
          head={['Source', 'Visits', 'Basket', 'Checkout', 'Saved', 'Saved rate']}
          rows={d.by_source.map((x) => {
            const st = Object.fromEntries(x.funnel.steps.map((s) => [s.key, s.sessions]))
            return [x.source, st.viewed ?? 0, st.basket ?? 0, st.checkout ?? 0, x.funnel.saved_any_path, pct(x.funnel.saved_any_path, st.viewed ?? 0)]
          })}
        />
      </Section>

      <Section title="By day">
        <DailyBars rows={d.daily} series="sessions" label="Visits" />
        <DailyBars rows={d.daily} series="checkout" label="Checkout visits" />
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Delivery checks" intro="Each check counted once by its result. Checks, not people.">
          <KeyTable head={['Result', 'Checks', 'Visits']} rows={d.delivery_checks.map((r) => [OUTCOME_WORDS[r.outcome] ?? r.outcome, r.checks, r.sessions])} />
        </Section>
        <Section title="What went wrong" intro="Fields that failed their check, and failed basket adds or orders, by kind.">
          <KeyTable head={['Field', 'Problem', 'Times', 'Visits']} rows={d.errors.map((r) => [r.field, r.error, r.events, r.sessions])} />
        </Section>
        <Section title="Where visits stopped" intro="The last step of visits that didn't save an order in this period.">
          <KeyTable head={['Page', 'Last step', 'Visits']} rows={d.exits.map((r) => [r.page_type, r.last_event, r.sessions])} />
        </Section>
      </div>

    </div>
  )
}

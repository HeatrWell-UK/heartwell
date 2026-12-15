import { Pill } from '@/components/admin/AdminUi'
import { CLASS_TONE, deadlineText, explain, SIGNAL_LABEL, SIGNALS, signalOf, stateLabel, type ClassifiedRow } from '@/lib/admin/conversions'

// Run 25: one order's three signals, straight from the database's classification (the same rows the
// Conversions page reads), so the order page and the console can never disagree. Each platform is
// shown on its own with its own consent, state, reason and deadline. Replaces Run 6's SignalStatus,
// which treated advertising consent as a blocker for GA4 too.

export function OrderSignals({
  rows,
  now,
  isTest,
  adsConsent,
  analytics,
}: {
  rows: ClassifiedRow[]
  now: Date
  isTest: boolean
  adsConsent: string | null
  analytics: string
}) {
  return (
    <section aria-labelledby="signals-heading" className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4">
      <h2 id="signals-heading" className="text-sm font-bold text-zinc-900">
        Meta and Google signals
      </h2>
      <dl className="grid gap-x-4 gap-y-1 text-xs text-zinc-700 sm:grid-cols-2">
        <div>
          <dt className="inline font-semibold">Advertising consent (Meta): </dt>
          <dd className="inline">{adsConsent ?? 'not recorded'}</dd>
        </div>
        <div>
          <dt className="inline font-semibold">Analytics consent (GA4): </dt>
          <dd className="inline">{analytics}</dd>
        </div>
      </dl>
      {isTest ? (
        <p className="text-sm text-zinc-600">Test order: nothing is ever sent to Meta or Google.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100">
          {SIGNALS.map((s) => {
            const r = rows.find((x) => signalOf(x) === s)
            const why = r ? explain(r) : null
            const open = r && ['eligible', 'needs_verification', 'missing_queue', 'failed', 'in_progress'].includes(r.class)
            return (
              <li key={s} className="flex flex-col gap-1 py-2" data-signal={s}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-800">{SIGNAL_LABEL[s]}</span>
                  {r ? <Pill tone={CLASS_TONE[r.class]}>{stateLabel(r)}</Pill> : <Pill>{s === 'meta_delivered' ? 'After delivery' : 'Not listed'}</Pill>}
                </div>
                {r && <p className="text-xs text-zinc-600">{r.reason}</p>}
                {open && r?.expires_at && <p className="text-xs font-semibold text-zinc-800">Deadline: {deadlineText(r.expires_at, now)}</p>}
                {why?.action && <p className="text-xs text-zinc-700">{why.action}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

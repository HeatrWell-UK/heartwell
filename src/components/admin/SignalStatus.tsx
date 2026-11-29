// Run 6 recovery (owner): every order says plainly where its Meta and Google
// signals stand, whether or not anything is waiting: Sent (with when), Waiting
// for you, Held, Failed, Skipped (with why), or why there can't be one (test
// order, no advertising consent, not created yet).

export interface OutboxRow {
  platform: string
  event_name: string
  status: string
  skip_reason: string | null
  sent_at: string | null
}

const LABEL: Record<string, { text: string; tone: string }> = {
  sent: { text: 'Sent', tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  sending: { text: 'Sending', tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  pending: { text: 'Waiting for you', tone: 'bg-amber-50 text-amber-900 ring-amber-200' },
  held: { text: 'Held: verify the order first', tone: 'bg-amber-50 text-amber-900 ring-amber-200' },
  failed: { text: 'Failed: not sent', tone: 'bg-red-50 text-red-800 ring-red-200' },
  skipped: { text: 'Skipped', tone: 'bg-zinc-100 text-zinc-700 ring-zinc-200' },
}

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }).format(new Date(iso))

export function SignalStatus({ rows, consent, isTest, delivered }: { rows: OutboxRow[]; consent: string | null; isTest: boolean; delivered: boolean }) {
  const lines: { name: string; row?: OutboxRow; missing: string }[] = [
    { name: 'Meta Purchase', row: rows.find((r) => r.platform === 'meta' && r.event_name === 'Purchase'), missing: 'Created when the order is staff-verified' },
    { name: 'Meta delivered', row: rows.find((r) => r.platform === 'meta' && r.event_name === 'OrderDelivered'), missing: delivered ? 'Not created' : 'After delivery' },
    { name: 'Google purchase', row: rows.find((r) => r.platform === 'ga4' && r.event_name === 'purchase'), missing: 'Created when the order is staff-verified' },
  ]
  const blocker = isTest ? 'Test order: never sent' : consent !== 'granted' ? 'No advertising consent: can’t be sent' : null
  return (
    <section aria-label="Meta and Google signals" className="flex flex-col gap-2 rounded-xl bg-white p-4 ring-1 ring-zinc-200">
      <h2 className="text-sm font-semibold text-zinc-900">Meta and Google</h2>
      <ul className="flex flex-col gap-1.5 text-sm">
        {lines.map(({ name, row, missing }) => {
          const label = row ? LABEL[row.status] : null
          return (
            <li key={name} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-zinc-700">{name}</span>
              {row && label ? (
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${label.tone}`}>
                  {label.text}
                  {row.status === 'sent' && row.sent_at ? ` · ${when(row.sent_at)}` : ''}
                  {row.status === 'skipped' && row.skip_reason ? `: ${row.skip_reason.replace(/_/g, ' ')}` : ''}
                </span>
              ) : (
                <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-200">{blocker ?? missing}</span>
              )}
            </li>
          )
        })}
      </ul>
      {blocker && <p className="text-xs text-zinc-500">{blocker}. Customers can now give this consent with a tick at checkout.</p>}
    </section>
  )
}

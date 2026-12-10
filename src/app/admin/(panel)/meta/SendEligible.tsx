'use client'

import { useState, useTransition } from 'react'
import { CLASS_LABEL, KIND_LABEL, receiptLine, timeLeft, type ConversionClass, type SendKind, type SendResult } from '@/lib/admin/conversions'
import { sendEligible } from './actions'

export interface KindPreview {
  kind: SendKind
  eligible: { ref: string; event: string; expiresAt: string | null }[]
  excluded: Partial<Record<ConversionClass, number>>
}

// Run 19: one card per kind. A press shows exactly what would go and what is
// left out, asks once, then reports what the server actually queued.
export function SendEligible({ previews }: { previews: KindPreview[] }) {
  const [open, setOpen] = useState<SendKind | null>(null)
  const [receipt, setReceipt] = useState<{ kind: SendKind; text: string; ok: boolean; refs: string[] } | null>(null)
  const [pending, start] = useTransition()

  const confirm = (kind: SendKind) =>
    start(async () => {
      const res = await sendEligible(kind)
      setOpen(null)
      setReceipt(
        res.ok
          ? { kind, ok: true, text: receiptLine(res.result as SendResult), refs: res.result.queued.map((q) => `${q.ref} · ${q.event.replace(':', ' ')}`) }
          : { kind, ok: false, text: res.message, refs: [] },
      )
    })

  return (
    <section aria-labelledby="send-eligible" className="flex flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-zinc-200">
      <div>
        <h2 id="send-eligible" className="text-lg font-bold">
          Send eligible
        </h2>
        <p className="text-sm text-zinc-600">
          Only staff-verified, consented, in-date events of real orders go. Each press checks every one again, sends at most 25, and is logged. Sent events can’t be withdrawn.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {previews.map((p) => {
          const n = p.eligible.length
          const label = KIND_LABEL[p.kind]
          return (
            <div key={p.kind} className="flex flex-col gap-2 rounded-lg p-3 ring-1 ring-zinc-200">
              <button
                type="button"
                disabled={n === 0 || pending}
                aria-expanded={open === p.kind}
                aria-controls={`send-${p.kind}`}
                onClick={() => {
                  setReceipt(null)
                  setOpen(open === p.kind ? null : p.kind)
                }}
                className="min-h-11 rounded-lg bg-zinc-900 px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600"
              >
                Send eligible {label.replace(' (', ' · ').replace(')', '')} ({n})
              </button>
              {Object.keys(p.excluded).length > 0 && (
                <p className="text-xs text-zinc-500">
                  Not included:{' '}
                  {Object.entries(p.excluded)
                    .map(([k, v]) => `${CLASS_LABEL[k as ConversionClass]} ${v}`)
                    .join(' · ')}
                </p>
              )}
              {open === p.kind && (
                <div id={`send-${p.kind}`} role="dialog" aria-label={`Confirm Send eligible ${label}`} className="flex flex-col gap-2 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-300">
                  <p className="text-sm font-semibold">
                    Send {n} {n === 1 ? 'event' : 'events'} now?
                  </p>
                  <ul className="max-h-48 overflow-y-auto text-xs">
                    {p.eligible.map((e) => (
                      <li key={`${e.ref}-${e.event}`} className="flex justify-between gap-2 border-b border-zinc-200 py-1 last:border-0">
                        <span className="font-mono">{e.ref}</span>
                        <span>{e.event.replace(':', ' ')}</span>
                        <span className="text-zinc-500">{timeLeft(e.expiresAt)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-2">
                    <button type="button" disabled={pending} onClick={() => confirm(p.kind)} className="min-h-11 flex-1 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white disabled:opacity-60">
                      {pending ? 'Sending…' : 'Yes, send now'}
                    </button>
                    <button type="button" disabled={pending} onClick={() => setOpen(null)} className="min-h-11 rounded-lg bg-white px-3 text-sm font-semibold ring-1 ring-zinc-300">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {receipt && (
        <div role="status" className={`rounded-lg p-3 text-sm ring-1 ${receipt.ok ? 'bg-emerald-50 text-emerald-950 ring-emerald-200' : 'bg-red-50 text-red-900 ring-red-200'}`}>
          <p>{receipt.text}</p>
          {receipt.refs.length > 0 && <p className="mt-1 font-mono text-xs">{receipt.refs.join(', ')}</p>}
          {receipt.ok && <p className="mt-1 text-xs">Meta’s and Google’s replies appear in the table below within a minute (refresh the page).</p>}
        </div>
      )}
    </section>
  )
}

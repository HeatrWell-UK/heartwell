'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { BATCH_CAP, CLASS_LABEL, KIND_LABEL, receiptLine, timeLeft, deadlineText, type ConversionClass, type SelectedResult, type SendKind } from '@/lib/admin/conversions'
import { sendSelected } from './actions'

const REVIEW_LABEL: Record<SendKind, string> = {
  purchase: 'Review eligible Meta Purchases',
  delivered: 'Review eligible Meta Deliveries',
  ga4: 'Review eligible GA4 Purchases',
  all: 'Review all eligible signals',
}
const EVENT_NAME: Record<string, string> = { 'meta:Purchase': 'Meta Purchase', 'meta:OrderDelivered': 'Meta Delivery', 'ga4:purchase': 'GA4 Purchase' }

export interface KindPreview {
  kind: SendKind
  batch: { id: string; ref: string; event: string; expiresAt: string | null }[]
  later: number
  excluded: Partial<Record<ConversionClass, number>>
}

// Run 19B: one card per kind. The confirmation lists the exact events (at most
// 25, oldest-expiring first) and only those ids go to the server, which checks
// each one again. Anything newly eligible needs its own look and confirmation.
export function SendEligible({ previews }: { previews: KindPreview[] }) {
  const router = useRouter()
  const [open, setOpen] = useState<SendKind | null>(null)
  const [receipt, setReceipt] = useState<{ kind: SendKind; ok: boolean; text: string; result?: SelectedResult } | null>(null)
  const [pending, start] = useTransition()

  const confirm = (p: KindPreview) =>
    start(async () => {
      const res = await sendSelected(
        p.kind,
        p.batch.map((b) => b.id),
      )
      setOpen(null)
      setReceipt(res.ok ? { kind: p.kind, ok: true, text: receiptLine(res.result), result: res.result } : { kind: p.kind, ok: false, text: res.message })
      // A fresh list for the next look: the old preview is never reused.
      router.refresh()
    })

  return (
    <section aria-labelledby="send-eligible" className="flex flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-zinc-200">
      <div>
        <h2 id="send-eligible" className="text-lg font-bold">
          Send what’s ready
        </h2>
        <p className="text-sm text-zinc-600">
          Only staff-verified, consented, in-date events of real orders go. You see the exact list (at most {BATCH_CAP}); only those are sent, each checked again. Every press is logged. Sent events can’t be withdrawn.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {previews.map((p) => {
          const n = p.batch.length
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
                {REVIEW_LABEL[p.kind]} ({n + p.later})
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
                <div id={`send-${p.kind}`} role="dialog" aria-label={`Confirm ${label}`} className="flex flex-col gap-2 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-300">
                  <p className="text-sm font-semibold">
                    Send these {n} {n === 1 ? 'event' : 'events'} now?
                  </p>
                  <ul className="max-h-48 overflow-y-auto text-xs">
                    {p.batch.map((e) => (
                      <li key={e.id} className="flex justify-between gap-2 border-b border-zinc-200 py-1 last:border-0">
                        <span className="font-mono">{e.ref}</span>
                        <span>{EVENT_NAME[e.event] ?? e.event.replace(':', ' ')}</span>
                        <span className="text-zinc-500">{e.expiresAt ? deadlineText(e.expiresAt) : timeLeft(e.expiresAt)}</span>
                      </li>
                    ))}
                  </ul>
                  {p.later > 0 && <p className="text-xs text-zinc-600">{p.later} more wait for the next batch, with their own confirmation.</p>}
                  <div className="flex gap-2">
                    <button type="button" disabled={pending} onClick={() => confirm(p)} className="min-h-11 flex-1 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white disabled:opacity-60">
                      {pending ? 'Queuing…' : `Yes, send these ${n}`}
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
        <div role="status" className={`rounded-lg p-3 text-sm ring-1 ${receipt.ok ? 'bg-sky-50 text-sky-950 ring-sky-200' : 'bg-red-50 text-red-900 ring-red-200'}`}>
          <p>{receipt.text}</p>
          {receipt.result && receipt.result.queued.length > 0 && <p className="mt-1 font-mono text-xs">Queued: {receipt.result.queued.map((q) => `${q.ref} · ${q.event.replace(':', ' ')}`).join(', ')}</p>}
          {receipt.result && receipt.result.refused.length > 0 && (
            <ul className="mt-1 text-xs">
              {receipt.result.refused.map((r) => (
                <li key={r.id}>
                  Refused {r.ref ?? 'unknown'}
                  {r.event ? ` · ${r.event.replace(':', ' ')}` : ''}: {r.reason}
                </li>
              ))}
            </ul>
          )}
          {receipt.ok && <p className="mt-1 text-xs">Queued is not accepted. Meta’s receipt (or GA4’s send) shows in the table within a minute.</p>}
        </div>
      )}
    </section>
  )
}

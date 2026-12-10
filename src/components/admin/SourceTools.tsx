'use client'

// Run 19B: two narrow, staff-confirmed source links on the order page.
// 1. WhatsApp first contact: the supervisor gives the time the customer first
//    messaged (UK or Pakistan clock); taps within 5 minutes either side are
//    shown, and staff pick one. Nothing links on its own.
// 2. The order's own consented visit, when that visit has ad evidence but no
//    timed touch: staff confirm with a note. Click ids are never copied and
//    nothing is sent to Meta.

import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { confirmOwnVisit, findWhatsappCandidates, linkWhatsappCandidate, type WaCandidate } from '@/app/admin/(panel)/orders/actions'

const input = 'min-h-11 rounded-lg border border-zinc-300 bg-white px-3 text-[16px] text-zinc-900 focus:border-zinc-900 focus:outline-none'
const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })

export interface OwnVisitCheck {
  eligible: boolean
  reason?: string
  visit?: { reference: string; started_at: string; order_at: string; source: string; medium: string | null; campaign: string | null; content: string | null }
}

export function WhatsappFirstContact({ orderId }: { orderId: string }) {
  const router = useRouter()
  const id = useId()
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [zone, setZone] = useState<'uk' | 'pk'>('uk')
  const [found, setFound] = useState<{ at: string; list: WaCandidate[] } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)

  const search = async () => {
    setBusy(true)
    setMsg(null)
    setPicked(null)
    const r = await findWhatsappCandidates(orderId, { date, time, zone }).catch(() => ({ ok: false as const, message: 'Couldn’t reach the server. Try again.' }))
    setBusy(false)
    if (r.ok) setFound({ at: r.firstContactAt, list: r.candidates })
    else setMsg({ ok: false, text: r.message })
  }
  const link = async (ref: string) => {
    if (!found) return
    setBusy(true)
    const r = await linkWhatsappCandidate(orderId, ref, found.at).catch(() => ({ ok: false, message: 'Couldn’t reach the server. Try again.' }))
    setBusy(false)
    setMsg({ ok: r.ok, text: r.message })
    if (r.ok) router.refresh()
  }

  return (
    <div className="mt-3 flex flex-col gap-2 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-200">
      <p className="text-sm font-semibold">No reference? Find the tap by first-contact time</p>
      <p className="text-xs text-zinc-600">Use the time of the customer’s first WhatsApp message (not when the order was saved). Taps 5 minutes either side are shown; you choose.</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <label className="flex flex-col text-xs font-semibold" htmlFor={`${id}-d`}>
          Date
          <input id={`${id}-d`} type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={input} />
        </label>
        <label className="flex flex-col text-xs font-semibold" htmlFor={`${id}-t`}>
          First message at
          <input id={`${id}-t`} type="time" step={60} required value={time} onChange={(e) => setTime(e.target.value)} className={input} />
        </label>
        <label className="flex flex-col text-xs font-semibold" htmlFor={`${id}-z`}>
          Clock
          <select id={`${id}-z`} value={zone} onChange={(e) => setZone(e.target.value as 'uk' | 'pk')} className={input}>
            <option value="uk">UK time</option>
            <option value="pk">Pakistan time</option>
          </select>
        </label>
        <button type="submit" disabled={busy || !date || !time} className="min-h-11 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Looking…' : 'Find taps'}
        </button>
      </form>
      {found && (
        <div className="text-sm">
          <p className="text-xs text-zinc-600">First contact {fmt(found.at)} UK time. {found.list.length === 0 ? 'No WhatsApp taps within 5 minutes.' : `${found.list.length} tap${found.list.length === 1 ? '' : 's'} within 5 minutes:`}</p>
          {found.list.length > 1 && <p className="text-xs font-semibold text-amber-800">More than one tap: check the product and the customer’s first message before choosing.</p>}
          <ul className="mt-1 flex flex-col gap-1">
            {found.list.map((c) => {
              const mins = Math.round(c.seconds_from_contact / 6) / 10
              return (
                <li key={c.reference} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-white p-2 ring-1 ring-zinc-200">
                  <span className="font-mono text-xs font-semibold">{c.reference}</span>
                  <span className="text-xs">{fmt(c.created_at)}</span>
                  <span className="text-xs text-zinc-600">{mins > 0 ? `${mins} min after` : `${Math.abs(mins)} min before`}</span>
                  <span className="text-xs">{c.product_name ?? c.page_context ?? 'unknown page'}</span>
                  {c.product_match && <span className="rounded bg-emerald-100 px-1.5 text-xs text-emerald-900">same product as the order</span>}
                  {c.has_consented_visit && <span className="rounded bg-sky-100 px-1.5 text-xs text-sky-900">has a consented visit</span>}
                  {c.taken_by_other ? (
                    <span className="text-xs text-zinc-500">linked to another order</span>
                  ) : c.linked_here ? (
                    <span className="text-xs text-emerald-800">linked to this order</span>
                  ) : picked === c.reference ? (
                    <span className="flex gap-1">
                      <button type="button" disabled={busy} onClick={() => void link(c.reference)} className="min-h-9 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white">
                        Yes, this is their tap
                      </button>
                      <button type="button" onClick={() => setPicked(null)} className="min-h-9 rounded-lg bg-white px-3 text-xs font-semibold ring-1 ring-zinc-300">
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => setPicked(c.reference)} className="min-h-9 rounded-lg bg-white px-3 text-xs font-semibold ring-1 ring-zinc-300">
                      Choose
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {msg && (
        <p role="status" className={`text-sm ${msg.ok ? 'text-emerald-800' : 'text-red-700'}`}>
          {msg.text}
        </p>
      )}
    </div>
  )
}

export function OwnVisitConfirm({ orderId, check }: { orderId: string; check: OwnVisitCheck }) {
  const router = useRouter()
  const id = useId()
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!check.eligible || !check.visit) return null
  const v = check.visit
  const mins = Math.round((Date.parse(v.order_at) - Date.parse(v.started_at)) / 60000)

  const save = async () => {
    setBusy(true)
    const r = await confirmOwnVisit(orderId, note).catch(() => ({ ok: false, message: 'Couldn’t reach the server. Try again.' }))
    setBusy(false)
    setMsg({ ok: r.ok, text: r.message })
    if (r.ok) router.refresh()
  }

  return (
    <div className="mt-3 flex flex-col gap-2 rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
      <p className="font-semibold">This order’s own visit came from an ad, but the visit has no timed touch</p>
      <p className="text-xs text-amber-950">
        Visit {v.reference} started {fmt(v.started_at)} UK time, {mins} minutes before the order, from {v.source}
        {v.medium ? ` / ${v.medium}` : ''}
        {v.content ? ` (${v.content})` : ''}. The customer gave advertising consent. Confirming copies only the source and ad name onto the order. No click id is copied and nothing is sent to Meta.
      </p>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label htmlFor={`${id}-n`} className="sr-only">
          How you know
        </label>
        <input id={`${id}-n`} required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="How you know (required)" className={`${input} flex-1`} />
        <button type="submit" disabled={busy || note.trim().length < 3} className="min-h-11 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Saving…' : 'Confirm this visit'}
        </button>
      </form>
      {msg && (
        <p role="status" className={msg.ok ? 'text-emerald-800' : 'text-red-700'}>
          {msg.text}
        </p>
      )}
    </div>
  )
}

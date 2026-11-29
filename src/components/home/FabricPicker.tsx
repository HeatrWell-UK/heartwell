'use client'

// "Your sofa, in your fabric" as something to play with (Run 6 recovery, owner:
// "do something extraordinary"): tap a swatch and it opens as a large sample
// in the arch, the fabric's own photo, with its name, collection and whether
// it costs more. Collections are tabs. Nothing is recoloured or invented: these
// are the real swatch photos the fabric picker uses. Under reduced motion the
// sample changes without the fade.

import { useState } from 'react'
import Image from 'next/image'
import type { FabricCollection } from '@/lib/catalogue/listing'
import { formatPrice } from '@/lib/format'
import { cn } from '@/lib/cn'

export function FabricPicker({ collections }: { collections: FabricCollection[] }) {
  const [tab, setTab] = useState(0)
  const [pick, setPick] = useState<{ c: number; f: number }>({ c: 0, f: 0 })
  const current = collections[tab]!
  const chosenCollection = collections[pick.c]!
  const chosen = chosenCollection.fabrics[pick.f] ?? chosenCollection.fabrics[0]!
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null
    if (n === null) return
    e.preventDefault()
    const next = (n + collections.length) % collections.length
    setTab(next)
    document.getElementById(`fabric-tab-${next}`)?.focus()
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-12">
      {/* The sample, in the room's arch. */}
      <figure className="mx-auto w-full max-w-[15.5rem] sm:max-w-[20rem] lg:max-w-none">
        <div className="relative aspect-[4/5] overflow-hidden rounded-t-[999px] rounded-b-[var(--radius-card)] bg-wine-deep p-2.5 shadow-[0_24px_50px_-24px_rgb(10_1_3/0.9)] ring-1 ring-gold-pale/60">
          <div key={chosen.code} className="hw-sample relative size-full overflow-hidden rounded-t-[999px] rounded-b-[calc(var(--radius-card)-4px)]" style={{ backgroundColor: chosen.hex ?? '#5A181A' }}>
            {chosen.image && <Image src={chosen.image} alt={`${chosen.name} fabric, close up`} fill sizes="(min-width: 1024px) 420px, 88vw" className="object-cover" />}
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,rgb(255_255_255/0.18),transparent_60%)]" />
          </div>
        </div>
        <figcaption className="mt-4 flex items-baseline justify-between gap-3 text-white" aria-live="polite">
          <span className="flex flex-col">
            <span className="font-display text-[26px] leading-tight text-gold-light lg:text-[30px]">{chosen.name}</span>
            <span className="text-[14px] text-on-wine-muted">{chosenCollection.name} collection</span>
          </span>
          <span className="shrink-0 text-[14px] text-on-wine">{chosenCollection.surcharge > 0 ? `+${formatPrice(chosenCollection.surcharge)}` : 'No extra cost'}</span>
        </figcaption>
      </figure>

      <div className="flex min-w-0 flex-col gap-4">
        <div role="tablist" aria-label="Fabric collections" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
          {collections.map((c, i) => (
            <button
              key={c.slug}
              id={`fabric-tab-${i}`}
              type="button"
              role="tab"
              aria-selected={i === tab}
              aria-controls="fabric-swatches"
              tabIndex={i === tab ? 0 : -1}
              onClick={() => setTab(i)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn(
                'min-h-11 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-colors',
                i === tab ? 'bg-gold-light text-wine' : 'bg-white/10 text-on-wine ring-1 ring-white/20 hover:bg-white/15',
              )}
            >
              {c.name} <span className="font-normal opacity-80">({c.fabrics.length})</span>
            </button>
          ))}
        </div>
        <ul id="fabric-swatches" role="tabpanel" aria-labelledby={`fabric-tab-${tab}`} className="grid grid-cols-5 gap-2.5 sm:grid-cols-6 lg:grid-cols-7 lg:gap-3">
          {current.fabrics.slice(0, 21).map((f, i) => {
            const on = pick.c === tab && pick.f === i
            return (
              <li key={f.code}>
                <button
                  type="button"
                  onClick={() => setPick({ c: tab, f: i })}
                  aria-pressed={on}
                  aria-label={`${f.name}, ${current.name}`}
                  className={cn('hw-swatch block w-full rounded-[6px] p-0.5', on ? 'ring-2 ring-gold-light' : 'ring-1 ring-transparent')}
                >
                  <span className="pinked relative block aspect-square w-full overflow-hidden" style={{ backgroundColor: f.hex ?? undefined }}>
                    {f.image && <Image src={f.image} alt="" fill sizes="(min-width: 1024px) 72px, 18vw" className="object-cover" />}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {current.fabrics.length > 21 && <p className="text-[14px] text-on-wine-muted">And {current.fabrics.length - 21} more in {current.name} on the fabrics page.</p>}
      </div>
    </div>
  )
}

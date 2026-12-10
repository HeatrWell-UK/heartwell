'use client'

// One price display for the whole shop (Run 6 recovery): tiles, cards,
// the product page, the buy bar and range pages all use it, so a piece shows
// the same numbers everywhere.
//
//   * The big number is what THIS visitor pays: the list price less the
//     season's £50 per unit while their window is live and the piece isn't
//     excluded; otherwise the list price. The page is drawn first with the list
//     price (the server doesn't know the visitor), then switches once the
//     browser has the window, so nobody is ever shown a price they can't get.
//   * The list price beside it is struck through only when it is a genuine
//     earlier selling price (referenceOk: unchanged for 28 days before the
//     season started, product_price_log). Otherwise it's labelled "list price",
//     never "was" (CMA pricing practices, DMCC Act 2024).
//   * The checkout, priced by the database, is always the authority.

import { useSeasonSettings } from '@/components/season/SeasonContext'
import { entitled, useEvent } from '@/components/offer/EventOffer'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'

export type PriceSize = 'sm' | 'md' | 'lg'

const BIG: Record<PriceSize, string> = { sm: 'text-[19px]', md: 'text-[24px]', lg: 'text-[36px] lg:text-[42px]' }

export function useSeasonAmount(list: number, excluded: boolean): { pay: number; off: number; title: string | null } {
  const state = useEvent(useSeasonSettings())
  if (!state || excluded || !entitled(state)) return { pay: list, off: 0, title: state?.copy.title ?? null }
  const off = Math.min(list, state.amount)
  return { pay: Math.round((list - off) * 100) / 100, off, title: state.copy.title }
}

export function SeasonPrice({
  list,
  referenceOk = false,
  excluded = false,
  from = false,
  size = 'sm',
  stack = false,
  compact = false,
  className,
}: {
  list: number
  referenceOk?: boolean
  excluded?: boolean
  /** "from £399" on tiles where sizes or colours differ. */
  from?: boolean
  size?: PriceSize
  /** Tiles: the amount on its own line, then the list price and the saving, so every card lines up. */
  stack?: boolean
  /** The buy bar: no saving chip, just the amount and the list price. */
  compact?: boolean
  className?: string
}) {
  const { pay, off, title } = useSeasonAmount(list, excluded)
  return (
    <span className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-1', className)}>
      <span className={cn('flex items-baseline gap-1.5', stack && 'basis-full')}>
        {from && <span className="text-[13px] text-slate">from</span>}
        <span className={cn('font-display leading-none tabular-nums text-ink', BIG[size])}>{formatPrice(pay)}</span>
      </span>
      {off > 0 &&
        (referenceOk ? (
          <>
            {/* relative: the hidden label is positioned against the price itself, never the page (Run 19D: it escaped the home ranges rail and widened the phone layout to 1582 px). */}
            <s className="relative text-[14px] tabular-nums text-slate">
              <span className="sr-only">Previously </span>
              {formatPrice(list)}
            </s>
            {!compact && <span className="rounded-full bg-velvet px-2 py-1 text-[12px] font-semibold leading-none text-white">Save {formatPrice(off)}</span>}
          </>
        ) : (
          <>
            <span className="text-[13px] tabular-nums text-slate">list price {formatPrice(list)}</span>
            {!compact && (
              <span className="rounded-full bg-velvet px-2 py-1 text-[12px] font-semibold leading-none text-white">
                {formatPrice(off)} off{title ? `, ${title.replace(/ sofa event$/, '')}` : ''}
              </span>
            )}
          </>
        ))}
    </span>
  )
}

/** Just the amount this visitor pays (size tiles and other small places). */
export function PayAmount({ list, excluded = false }: { list: number; excluded?: boolean }) {
  const { pay } = useSeasonAmount(list, excluded)
  return <span className="tabular-nums">{formatPrice(pay)}</span>
}

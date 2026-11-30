'use client'

import { useRef, type RefObject } from 'react'
import { useBottomCover } from '@/lib/ui/bottom-cover'
import type { WhatsAppButtonProps } from '@/components/ui/WhatsAppButton'
import { BarWhatsApp } from '@/components/whatsapp/BarWhatsApp'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { SeasonPrice } from '@/components/ui/SeasonPrice'

/**
 * "Add £749" at the bottom of the screen whenever the page's own "Add to
 * basket" is off screen, above or below (audit A1, owner 31 October 2026):
 * people from ads land with that button two screens down. It does exactly what
 * the main button does. WhatsApp sits beside it, so the floating WhatsApp
 * button steps aside on product pages (globals.css, [data-buy-bar]).
 *
 * Phones show it from the first paint (the main button is always below the
 * first screen there); wider screens wait until the page knows where the main
 * button is. Hidden, and out of the tab order, while the main button is on
 * screen.
 */
export function StickyBuyBar({
  price,
  list,
  referenceOk,
  excluded,
  onAdd,
  name,
  detail,
  whatsApp,
}: {
  price: number
  /** Run 6: the list price and reference rule, for the shared price display. */
  list: number
  referenceOk: boolean
  excluded: boolean
  onAdd: () => void
  /** The page's own Add button (kept for the caller; the bar is always shown since Run 6). */
  watch?: RefObject<HTMLElement | null>
  /** Shown beside the button on wide screens: "Ashton" and "5 seater corner, high back · Grey". */
  name: string
  detail: string | null
  whatsApp: Omit<WhatsAppButtonProps, 'children' | 'className'> & { noun: string }
}) {
  // Run 6 recovery (owner): pinned the whole time, like the basket's and checkout's bars.
  const shown = true
  const bar = useRef<HTMLDivElement>(null)
  // Room at the end of the page while it's up, so it never covers the footer or a focused link.
  useBottomCover('buy-bar', bar, shown)

  const { noun, ...chat } = whatsApp
  const amount = formatPrice(price)

  return (
    <div
      ref={bar}
      data-buy-bar=""
      style={{ bottom: 'var(--hw-consent-h, 0px)' }}
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 transition-transform duration-200 print:hidden lg:px-6 lg:pb-3 lg:pt-3',
      )}
    >
      {/* Lined up with the page's content (1200 px less its side padding). */}
      <div className="mx-auto flex max-w-[1152px] items-center gap-3">
        {/* Run 6 (Loaf, Castlery): the piece and its price, on phones too. */}
        <p className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-display text-[17px] leading-tight lg:text-[22px]">{name}</span>
          {detail && <span className="hidden truncate text-[14px] text-slate lg:block">{detail}</span>}
          <SeasonPrice list={list} referenceOk={referenceOk} excluded={excluded} compact className="flex-nowrap [&>span:first-child>span:last-child]:text-[18px]" />
        </p>
        <BarWhatsApp {...chat} label={`Ask about this ${noun} on WhatsApp`} />
        <button
          type="button"
          onClick={onAdd}
          aria-label={`Add ${amount} to basket`}
          className="metal metal-thin min-h-[52px] shrink-0 rounded-full bg-velvet-sheen px-5 text-[16px] font-semibold text-white lg:min-w-[300px] lg:px-6 lg:text-[17px]"
        >
          Add to basket
        </button>
      </div>
    </div>
  )
}

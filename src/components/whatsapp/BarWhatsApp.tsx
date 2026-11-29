'use client'

// The WhatsApp button inside the pinned bars (product page, basket, checkout;
// Run 6 recovery, owner): a round button between the price and the main
// action, wearing the season's Santa hat like the floating one. Where a bar
// has it, the floating button steps aside (globals.css, [data-buy-bar]).

import { WhatsAppButton, type WhatsAppButtonProps } from '@/components/ui/WhatsAppButton'
import { WhatsAppGlyph } from '@/components/ui/WhatsAppGlyph'
import { SantaHat } from '@/components/season/SantaHat'

export function BarWhatsApp({ label, ...chat }: Omit<WhatsAppButtonProps, 'children' | 'className'> & { label: string }) {
  return (
    <span className="relative shrink-0">
      <WhatsAppButton
        {...chat}
        className="flex size-[52px] items-center justify-center rounded-full bg-velvet-sheen text-white no-underline shadow-[inset_0_0_0_1.5px_rgba(233,204,123,.75),0_6px_16px_rgba(58,10,18,.28)] hover:text-white hover:brightness-110"
      >
        {/* The floating button's look: a velvet ring with a gold edge round a white disc. */}
        <span className="flex size-[38px] items-center justify-center rounded-full bg-white">
          <WhatsAppGlyph size={25} />
        </span>
        <span className="sr-only">{label}</span>
      </WhatsAppButton>
      <SantaHat className="-top-[14px] left-0.5 w-[28px] -rotate-[20deg]" />
    </span>
  )
}

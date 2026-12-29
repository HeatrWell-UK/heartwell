'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { BasketIcon, MinusIcon, PlusIcon, TrashIcon, InfoIcon } from '@phosphor-icons/react'
import { Badge } from '@/components/ui/Badge'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Price } from '@/components/ui/Price'
import { FEATURES } from '@/config/features'
import { PROMISES } from '@/config/promises'
import { formatPrice } from '@/lib/format'
import { useBasket } from '@/lib/basket/store'
import { useHydrated } from '@/lib/basket/use-hydrated'
import { MAX_QUANTITY } from '@/lib/basket/model'
import { productHref } from '@/lib/product/helpers'
import type { ShopOffers } from '@/lib/offers/welcome'
import { OfferStrip } from '@/components/offer/OfferStrip'
import { WelcomeNote } from '@/components/offer/WelcomeOffer'
import { EventNote } from '@/components/offer/EventOffer'
import { useBasketOffer } from '@/components/offer/useBasketOffer'
import { PayRows } from '@/components/checkout/PayRows'
import { MinimumNote } from '@/components/checkout/MinimumNote'
import { refreshBasket } from './actions'
import { useBottomCover } from '@/lib/ui/bottom-cover'
import { BarWhatsApp } from '@/components/whatsapp/BarWhatsApp'

const NEXT = [
  'Place your order. No card, no deposit and no account.',
  'Ask for confirmation on WhatsApp: we send back your details, you reply to confirm, and we ring to book your delivery day.',
  'Pay the driver in full, in cash or by bank transfer, once it’s in your room. No finance.',
]

export function BasketView({ offers }: { offers: ShopOffers }) {
  const basket = useBasket()
  const hydrated = useHydrated()
  const offer = useBasketOffer(basket.lines, offers)
  // Run 6 recovery (owner): on phones a full-width Checkout bar is always pinned at the bottom; WhatsApp rides above it.
  const checkoutBar = useRef<HTMLDivElement>(null)
  useBottomCover('basket-bar', checkoutBar, hydrated && basket.lines.length > 0 && FEATURES.checkout && offer.short === 0)
  const [removed, setRemoved] = useState(0)
  const refreshed = useRef(false)

  // Once per visit: bring titles, photos and prices up to date, and drop anything withdrawn.
  useEffect(() => {
    if (!hydrated || refreshed.current || basket.lines.length === 0) return
    refreshed.current = true
    const identities = basket.lines.map(({ id, variantId, materialId }) => ({ id, variantId, materialId }))
    refreshBasket(identities)
      .then((res) => {
        if (!res.ok) return
        setRemoved(Object.values(res.views).filter((v) => v === null).length)
        basket.refresh(res.views)
      })
      .catch(() => {
        // Offline or the server is busy: the stored details still show, and checkout re-prices everything.
      })
  }, [hydrated, basket])

  // A screen-tall space while the basket is read from the device, and for an
  // empty basket, so the footer never jumps into view (no layout shift).
  if (!hydrated) return <div className="min-h-svh" aria-busy="true" />

  if (basket.lines.length === 0) {
    return (
      <div className="flex min-h-svh flex-col items-start gap-5">
        {removed > 0 && <RemovedNotice count={removed} />}
        <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-gold-tint text-velvet">
          <BasketIcon size={28} />
        </span>
        <p className="max-w-[32rem] text-[17px] leading-relaxed text-slate">
          Your basket is empty. Whatever you add stays here on this phone. You pay in full on delivery, in cash or by bank transfer.
        </p>
        <ButtonLink href="/sofas">Shop sofas</ButtonLink>
      </div>
    )
  }

  // Shown as the database works it out; checkout's figure is the one that counts.
  const toPay = basket.subtotal - offer.amount
  const canCheckout = FEATURES.checkout && offer.short === 0

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-12">
      <div className="flex flex-col gap-4">
        {removed > 0 && <RemovedNotice count={removed} />}
        <ul className="flex flex-col divide-y divide-line-soft border-y border-line-soft">
          {basket.lines.map((line) => (
            <li key={line.id} className="flex gap-3 py-4">
              <Link href={productHref(line.view.slug, line.view.sku)} className="relative size-[88px] shrink-0 overflow-hidden rounded-2xl bg-stone">
                {line.view.image && <Image src={line.view.image} alt="" width={88} height={88} className="size-full object-cover" />}
                <span className="sr-only">{line.view.title}</span>
              </Link>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Link href={productHref(line.view.slug, line.view.sku)} className="font-semibold leading-snug text-ink no-underline hover:underline">
                  {line.view.title}
                </Link>
                <span className="text-sm text-slate">{line.view.option}</span>
                {line.view.madeToOrder && (
                  <span>
                    <Badge>Made to order</Badge>
                  </span>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center rounded-full border border-line">
                    <button
                      type="button"
                      aria-label={`One fewer ${line.view.title}`}
                      disabled={line.quantity <= 1}
                      onClick={() => basket.setQuantity(line.id, line.quantity - 1)}
                      className="flex size-11 items-center justify-center rounded-full text-velvet disabled:text-field"
                    >
                      <MinusIcon aria-hidden="true" size={18} weight="bold" />
                    </button>
                    <span className="min-w-6 text-center font-semibold tabular-nums" aria-live="polite">
                      <span className="sr-only">Quantity </span>
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label={`One more ${line.view.title}`}
                      disabled={line.quantity >= MAX_QUANTITY}
                      onClick={() => basket.setQuantity(line.id, line.quantity + 1)}
                      className="flex size-11 items-center justify-center rounded-full text-velvet disabled:text-field"
                    >
                      <PlusIcon aria-hidden="true" size={18} weight="bold" />
                    </button>
                  </div>
                  {(() => {
                    // Run 6 recovery: the season's £50 per unit on this line, while the visitor's window is live.
                    const list = line.view.unitPrice * line.quantity
                    const off = offer.kind === 'event' && line.view.offerTier !== 'EXCLUDED' ? Math.min(list, offers.event.mtoAmount * line.quantity) : 0
                    return off > 0 ? (
                      <span className="flex flex-col items-end gap-0.5 text-right">
                        <Price amount={list - off} className="text-[20px]" />
                        <span className="text-[12px] text-slate">list price {formatPrice(list)}</span>
                        <span className="rounded-full bg-velvet px-2 py-0.5 text-[11px] font-semibold text-white">You save {formatPrice(off)}</span>
                      </span>
                    ) : (
                      <Price amount={list} className="text-[20px]" />
                    )
                  })()}
                </div>
                <button
                  type="button"
                  onClick={() => basket.remove(line.id)}
                  className="flex min-h-11 items-center gap-1.5 self-start text-sm font-semibold text-velvet"
                >
                  <TrashIcon aria-hidden="true" size={18} />
                  Remove<span className="sr-only"> {line.view.title}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
        <Link href="/sofas" className="self-start text-[15px] font-semibold">
          Keep shopping
        </Link>
      </div>

      <div className="flex flex-col gap-6 lg:sticky lg:top-6">
        <section aria-labelledby="summary" className="hw-panel flex flex-col gap-4 px-5 py-6 lg:px-7 lg:py-7">
          <h2 id="summary" className="text-[26px] leading-tight">
            Summary
          </h2>
          {offer.event ? (
            <EventNote state={offer.event} units={offer.kind === 'event' ? offer.eventUnits : 0} compact />
          ) : offer.kind === 'ad' ? (
            <OfferStrip amount={offer.amount} code={offers.code} />
          ) : (
            <WelcomeNote state={offer.welcome} amount={offers.welcome.amount} hours={offers.welcome.hours} />
          )}
          <dl className="flex flex-col gap-2 text-[15px]">
            <div className="flex justify-between">
              <dt>
                {basket.count} {basket.count === 1 ? 'item' : 'items'}
              </dt>
              <dd>{formatPrice(basket.subtotal)}</dd>
            </div>
            {offer.kind === 'event' && offer.event ? (
              <>
                <div className="flex justify-between">
                  <dt>
                    {offer.event.copy.title} ({offer.eventUnits} × {formatPrice(offer.event.amount)})
                  </dt>
                  <dd>−{formatPrice(offer.eventAmount)}</dd>
                </div>
              </>
            ) : (
              offer.amount > 0 && (
                <div className="flex justify-between">
                  <dt>{offer.kind === 'welcome' ? `Welcome offer (${basket.count} × ${formatPrice(offers.welcome.amount)})` : 'Your offer'}</dt>
                  <dd>−{formatPrice(offer.amount)}</dd>
                </div>
              )
            )}
            <div className="flex justify-between">
              <dt>Delivery</dt>
              <dd className="font-semibold text-velvet">Free for most postcodes</dd>
            </div>
            <PayRows total={toPay} from={basket.subtotal} className="mt-1" />
          </dl>
          <p className="text-sm leading-snug text-slate">
            {PROMISES.delivery.chargedAreas} pay a delivery charge, shown at checkout, where you can also add upstairs delivery, assembly and old sofa removal.
          </p>
          {offer.short > 0 && <MinimumNote short={offer.short} minimum={offers.minOrder} subtotal={basket.subtotal} />}
          {canCheckout ? (
            <span className="hidden lg:block">
              <ButtonLink data-journey-cta="basket_summary" href="/checkout" block className="metal metal-thin">
                Go to checkout
              </ButtonLink>
            </span>
          ) : (
            <>
              <Button block disabled>
                Go to checkout
              </Button>
              {!FEATURES.checkout && <p className="text-sm text-slate">Checkout is switched on in the next build phase.</p>}
            </>
          )}
        </section>

        {/* What happens after the button, so nobody wonders whether they're about to pay. */}
        <section aria-labelledby="next-steps" className="flex flex-col gap-3 px-1">
          <h2 id="next-steps" className="text-[20px] leading-tight">
            What happens next
          </h2>
          <ol className="flex flex-col gap-3">
            {NEXT.map((step, i) => (
              <li key={step} className="flex items-start gap-3 text-[15px] leading-snug">
                <span aria-hidden="true" className="bg-gold-sheen flex size-7 shrink-0 items-center justify-center rounded-full font-display text-[14px] text-wine">
                  {i + 1}
                </span>
                <span className="pt-1">{step}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
      {/* Run 6 recovery: the way to checkout stays in reach on phones (hidden while the real button is on screen). */}
      {canCheckout && (
        <div ref={checkoutBar} data-buy-bar="mobile" style={{ bottom: 'var(--hw-consent-h, 0px)' }} className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-line bg-white px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-8px_24px_rgb(34_23_26/0.1)] lg:hidden">
          <span className="flex shrink-0 flex-col leading-tight">
            <span className="text-[11px] text-slate">To pay on delivery</span>
            <span className="font-display text-[20px] text-ink">{formatPrice(toPay)}</span>
          </span>
          <BarWhatsApp
            message={`Hello Heartwell, I have a question about the pieces in my basket: ${basket.lines.map((l) => `${l.quantity} x ${l.view.title} (${l.view.option})`).join('; ')}.`}
            context="basket-bar"
            label="Ask about your basket on WhatsApp"
          />
          <ButtonLink data-journey-cta="basket_sticky" href="/checkout" className="metal metal-thin min-h-[52px] flex-1 px-5 text-[16px]">
            Go to checkout
          </ButtonLink>
        </div>
      )}
    </div>
  )
}

function RemovedNotice({ count }: { count: number }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-[var(--radius-field)] bg-gold-cream-tint p-3 text-[15px]">
      <InfoIcon aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-velvet" />
      {count === 1 ? 'One item is no longer available, so we took it out of your basket.' : `${count} items are no longer available, so we took them out of your basket.`}
    </p>
  )
}


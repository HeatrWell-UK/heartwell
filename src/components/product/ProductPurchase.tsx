'use client'

import { journey, toCode } from '@/lib/journey/browser'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Price } from '@/components/ui/Price'
import { PayAmount, SeasonPrice } from '@/components/ui/SeasonPrice'
import { buttonClasses } from '@/components/ui/Button'
import { WhatsAppGlyph } from '@/components/ui/WhatsAppGlyph'
import { WhatsAppButton } from '@/components/ui/WhatsAppButton'
import { SITE_URL } from '@/config/site'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { useBasket } from '@/lib/basket/store'
import { track } from '@/lib/tracking/browser'
import { unitPrice } from '@/lib/catalogue/pricing'
import { backOptions, optionLabel, productHref, sizeOptions } from '@/lib/product/helpers'
import { morePhotosMessage } from '@/lib/whatsapp/handoff'
import { openWhatsAppHelp } from '@/lib/whatsapp/help'
import type { ProductPageData } from '@/lib/product/types'
import { Gallery } from './Gallery'
import { SaveButton } from './SaveButton'
import { FabricSheet, FabricSwatch, type ChosenFabric } from './FabricSheet'
import { AddedSheet, type AddedItem } from './AddedSheet'
import { StickyBuyBar } from './StickyBuyBar'
import { OfferStrip, useOfferEnds } from '@/components/offer/OfferStrip'
import { useWelcome, WelcomePanel } from '@/components/offer/WelcomeOffer'
import { ChristmasDeliveryNote, entitled, EventPanel, useEvent } from '@/components/offer/EventOffer'
import { orderOffer } from '@/lib/offers/event'
import { WhatsAppTopic } from '@/components/whatsapp/WhatsAppTopic'
import { ScalePlan } from '@/components/catalogue/ScalePlan'
import { planFrame, sizeLabel } from '@/lib/catalogue/range-sizes'
import { dealFor, dealLabel } from '@/lib/catalogue/deal'
import { homeSwatches } from '@/lib/home/picks'
import { welcomeOff, type ShopOffers } from '@/lib/offers/welcome'
import type { Layout } from '@/lib/product/measurements'
import { Medallion } from '@/components/catalogue/Arcade'
import { gallerySlides } from '@/lib/product/gallery'
import { searchName, withNoun } from '@/lib/product/naming'
import type { DeliveryDates } from '@/lib/delivery/fresh'
import { PostcodeCheck } from './PostcodeCheck'
import { InfoIcon } from '@phosphor-icons/react'
import { useSmartSticky } from '@/lib/ui/smart-sticky'
import { rememberViewed } from '@/lib/basket/viewed'

export type PurchaseProduct = Pick<
  ProductPageData,
  | 'id'
  | 'slug'
  | 'title'
  | 'referenceOk'
  | 'typeName'
  | 'basePrice'
  | 'wasPrice'
  | 'madeToOrder'
  | 'madeInUk'
  | 'variants'
  | 'siblings'
  | 'fabrics'
  | 'gallery'
  | 'closeUps'
  | 'range'
  | 'offerTier'
  | 'axis1Value'
  | 'axis2Value'
  | 'shape'
>

/** A size's top view and seats, keyed by the product's slug, for the size cards. */
export type SizePlans = Record<string, { plan: Layout | null; seats: number | null }>

/**
 * Everything on the product page that changes with the customer's choices:
 * photos, colour or fabric, size and back style, price, and adding to the
 * basket. The details below the buttons are server-rendered and passed in.
 */
export function ProductPurchase({
  product: p,
  initialVariantId,
  initialFabric,
  adAmount,
  offers,
  plans,
  topView,
  crumbs,
  delivery,
  children,
}: {
  product: PurchaseProduct
  initialVariantId: string | null
  initialFabric: ChosenFabric | null
  plans: SizePlans
  /** This piece's top view with its measurements, the photos' last slide. */
  topView: { layout: Layout; height: number | null } | null
  /** Where the piece sits in the shop, shown at the top of the photos' velvet stage. */
  crumbs?: ReactNode
  /** When most orders placed today arrive ("Tue 3 – Thu 5 November"), brought up to today in the browser. */
  delivery: DeliveryDates
  /** What an ad visitor’s offer takes off this piece (its tier's amount). */
  adAmount: number
  /** The welcome offer, the minimum order, and the ad offer's code and amounts. */
  offers: ShopOffers
  children: ReactNode
}) {
  const basket = useBasket()
  const [variantId, setVariantId] = useState(initialVariantId)
  const [fabric, setFabric] = useState<ChosenFabric | null>(initialFabric)
  const [fabricsOpen, setFabricsOpen] = useState(false)
  const [added, setAdded] = useState<AddedItem | null>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  // Run 7: on desktops whichever column is shorter pins, and one taller than the window
  // scrolls until its foot is in view before it holds, so the thumbnails or the buy box are never cut off.
  const photoColumn = useRef<HTMLDivElement>(null)
  const buyColumn = useRef<HTMLDivElement>(null)
  useSmartSticky(photoColumn)
  useSmartSticky(buyColumn)

  // Run 7: remembered on this device only, for the home page's "Pick up where you left off".
  useEffect(() => {
    rememberViewed(p.slug)
  }, [p.slug])

  const variant = p.variants.find((v) => v.id === variantId) ?? p.variants[0] ?? null
  const price = unitPrice(p.basePrice, variant?.priceAdjustment ?? 0, fabric?.collection.surcharge ?? 0)
  const option = optionLabel(variant, fabric)
  const noun = p.typeName.toLowerCase()
  const fabricCount = p.fabrics.reduce((n, c) => n + c.fabrics.length, 0)

  // Once the customer changes colour or fabric, keep the address in step so a
  // shared link opens on their choice. Every other parameter (an ad's utm_ and
  // click IDs) is kept exactly as it arrived.
  const chosen = useRef(false)
  useEffect(() => {
    if (!chosen.current || !variant) return
    const url = new URL(window.location.href)
    url.searchParams.set('variant', variant.sku)
    if (fabric) url.searchParams.set('fabric', fabric.fabric.code)
    else url.searchParams.delete('fabric')
    if (url.href !== window.location.href) window.history.replaceState(null, '', url)
  }, [variant, fabric])

  // ViewContent for each colourway looked at (variant ID = the Meta catalogue item ID).
  const viewedId = variant?.id
  useEffect(() => {
    if (viewedId) track('ViewContent', { contentIds: [viewedId], contentName: p.title, value: price })
    // Price follows the colourway; only a new colourway is a new view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewedId])

  // The photos: this colourway's, the chosen fabric's, the others, the close-ups and the top view (audit A2),
  // described as people search ("Ashton 5 Seater Corner Sofa, High Back in grey").
  const photoName = searchName({ title: p.title, typeName: p.typeName, shape: p.shape, axis1Value: p.axis1Value, axis2Value: p.axis2Value, rangeName: p.range?.name ?? null, recliner: false })
  const slides = useMemo(
    () =>
      gallerySlides({
        title: photoName,
        rangeName: p.range?.name ?? p.title,
        variant,
        gallery: p.gallery,
        fabric: fabric ? { name: fabric.fabric.name, collection: fabric.collection.name, image: fabric.fabric.image } : null,
        closeUps: p.closeUps,
        topView,
      }),
    [photoName, p.title, p.range, p.gallery, p.closeUps, variant, fabric, topView],
  )
  // Straight to the fabric's own photo once one is chosen here (not when a link opens on one).
  const [fabricPicked, setFabricPicked] = useState(false)

  const colourName = fabric ? null : (variant?.colourName ?? null)
  const sizes = sizeOptions(p.siblings, p.slug, colourName, fabric?.fabric.code ?? null)
  const backs = backOptions(p.siblings, p.slug, colourName, fabric?.fabric.code ?? null)
  // Each size's top view, all to one scale (the same drawings as the range page).
  const frame = planFrame(sizes.map((s) => plans[s.slug]?.plan ?? null))

  // A was-price, with the same colourway or fabric difference as today's price.
  const deal = dealFor(price, p.wasPrice === null ? null : unitPrice(p.wasPrice, variant?.priceAdjustment ?? 0, fabric?.collection.surcharge ?? 0))

  // One offer comes off what's paid on delivery, while it's live: during the
  // Christmas and New Year event £50 off a made-to-order sofa; otherwise the
  // welcome offer or an ad visitor's, whichever takes more off (as the
  // database decides, calculate_order_offer).
  const welcome = useWelcome(offers.welcome.enabled)
  const event = useEvent(offers.event)
  const adEnds = useOfferEnds()
  const adOff = adEnds ? Math.min(adAmount, price) : 0
  const welcomeAmount = welcomeOff(1, price, offers.welcome.amount)
  const outcome = orderOffer([{ madeToOrder: p.madeToOrder, tier: p.offerTier ?? null, unitPrice: price, quantity: 1 }], {
    event: event !== null,
    entitled: entitled(event),
    eventAmount: offers.event.mtoAmount,
    ad: adEnds !== null,
    amounts: offers.amounts,
    welcome: welcome.kind === 'live',
    welcomeAmount: offers.welcome.amount,
  })
  // In the season: the panel while this visitor's window is live (or the honest ended note), never the welcome or ad strips.
  const showEvent = event !== null && (outcome.kind === 'event' || event.window.kind === 'ended')
  const showWelcome = event === null && welcome.kind !== 'none' && welcomeAmount > adOff
  const offer = { kind: outcome.kind, amount: outcome.amount }
  const offerOff = offer.amount

  // "5 seater corner sofa, high back": the size with the word people search for (audit A3).
  const sizeText = p.axis1Value ? [withNoun(p.axis1Value, p.shape, p.typeName), p.axis2Value].filter((v): v is string => Boolean(v)).map(sizeLabel) : []
  const heading =
    p.range && sizeText.length > 0
      ? { name: p.range.name, detail: sizeText.map((t, i) => (i ? t.charAt(0).toLowerCase() + t.slice(1) : t)).join(', ') }
      : { name: withNoun(p.title, p.shape, p.typeName), detail: null }

  const addToBasket = () => {
    if (!variant) return
    const image = variant.image ?? p.gallery[0] ?? null
    basket.add({
      variantId: variant.id,
      materialId: fabric?.fabric.id ?? null,
      view: { slug: p.slug, sku: variant.sku, title: p.title, option, image, unitPrice: price, madeToOrder: p.madeToOrder, offerTier: p.offerTier },
    })
    setAdded({ title: p.title, option, image, price })
    track('AddToCart', { contents: [{ id: variant.id, quantity: 1, item_price: price }], contentName: p.title, value: price })
    journey('basket_add', { outcome: 'success', variantId: variant.id, quantity: 1 })
  }

  const pageUrl = `${SITE_URL}${productHref(p.slug, variant?.sku, fabric?.fabric.code)}`
  const waMessage = `Hi Heartwell, I have a question about the ${p.title} (${option}): ${pageUrl}`

  // Run 6 recovery: how it's made, then what it comes in, in one line (the badges said the first part on their own).
  const madeLine = p.madeToOrder && p.madeInUk ? 'Made to order in the UK. ' : p.madeToOrder ? 'Made to order. ' : p.madeInUk ? 'Made in the UK. ' : 'Ready made. '
  const availabilityLine = madeLine + [
    sizes.length > 1 ? `Available in ${sizes.length} sizes` : 'Available',
    p.madeToOrder && fabricCount > 0 ? `${fabricCount} fabrics` : null,
    p.variants.length > 1 ? `${p.variants.length} colours` : p.variants[0]?.colourName ? `${p.variants[0].colourName} as shown` : null,
  ]
    .filter(Boolean)
    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1')

  return (
    <>
      <div className="mx-auto max-w-[1200px] lg:grid lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-12 lg:px-6 lg:pt-4">
        {/*
          The photos on a velvet stage, in their lit alcove: a band across phones, a panel beside the buy box on desktops.
          On phones it's kept tight (audit A1), so the name and price are on the first screen under it, and the
          "Pay on delivery" coin stands on the photo's floor.
        */}
        <div ref={photoColumn} className="lg:sticky lg:top-[calc(var(--hw-bar-h,0px)+16px)] lg:self-start">
          <div className="hw-velvet hw-gold-edge overflow-hidden px-4 pb-5 lg:rounded-[var(--radius-panel)] lg:border-b-0 lg:px-8 lg:pb-9">
            {crumbs}
            <div className={crumbs ? 'pt-0.5 lg:pt-1' : 'pt-4 lg:pt-5'}>
              <Gallery
                key={`${variant?.id ?? 'none'}-${fabric?.fabric.code ?? ''}`}
                slides={slides}
                start={fabricPicked && fabric?.fabric.image ? 1 : 0}
                noun={noun}
                priority
                overlay={
                  <>
                    <SaveButton slug={p.slug} sku={variant?.sku ?? null} noun={noun} className="right-1 top-1 size-11" />
                    {variant && <Medallion label="In full" value="Pay on delivery" small />}
                    {/* Above the phone's dots, on the side away from the coin. */}
                    <WhatsAppButton
                      message={morePhotosMessage({ title: p.title, option, code: variant?.sku ?? null, url: pageUrl })}
                      context="product-photos"
                      productId={p.id}
                      variantId={variant?.id}
                      productName={p.title}
                      className="absolute bottom-14 left-3 z-[2] inline-flex h-11 items-center gap-1.5 rounded-full bg-white/95 pl-2.5 pr-3.5 text-[14px] font-semibold text-velvet shadow-sm lg:bottom-7 lg:left-5"
                    >
                      <WhatsAppGlyph size={20} />
                      Need more Photos?
                    </WhatsAppButton>
                  </>
                }
              />
            </div>
          </div>
        </div>

        <div ref={buyColumn} className="flex flex-col px-4 pt-3.5 lg:sticky lg:top-[calc(var(--hw-bar-h,0px)+16px)] lg:self-start lg:px-0 lg:pt-2">
          <div className="flex flex-col gap-3">
            {/*
              "Salone" over "5 seater corner": the same name and size the tiles use; the full title is still the heading's text.
              The price stands beside the name (audit A1), so both are on a phone's first screen above the buy bar.
            */}
            <div className="flex items-start justify-between gap-4">
              <h1 className="flex min-w-0 flex-col gap-1.5">
                <span className={cn('leading-none', heading.name.length > 12 ? 'text-[32px] lg:text-[44px]' : 'text-[40px] lg:text-[52px]')}>{heading.name}</span>
                {heading.detail && <span className="font-sans text-[17px] leading-snug tracking-normal text-slate">{heading.detail}</span>}
              </h1>
              {deal ? (
                <p className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5 text-right">
                  <span className="sr-only">Now </span>
                  <Price amount={price} className="text-[34px] leading-none lg:text-[40px]" />
                  <span className="flex items-center gap-2">
                    <s className="font-display text-[19px] leading-none text-slate decoration-[1.5px]">
                      <span className="sr-only">, was </span>
                      {formatPrice(deal.was)}
                    </s>
                    <span className="rounded-full bg-gold-pale px-2.5 py-1 text-[13px] font-semibold leading-none text-wine">{dealLabel(deal, formatPrice)}</span>
                  </span>
                </p>
              ) : (
                <SeasonPrice
                  list={price}
                  referenceOk={p.referenceOk}
                  excluded={p.offerTier === 'EXCLUDED'}
                  size="lg"
                  stack
                  className="max-w-[48%] shrink-0 justify-end pt-0.5 text-right [&>span:first-child]:justify-end"
                />
              )}
            </div>
            {/* Run 6 (after Loaf): what this piece comes in, in one line. */}
            <p className="-mt-1 text-[15px] leading-snug text-slate">{availabilityLine}</p>
            {showEvent && event && <EventPanel state={event} amount={offerOff} noun={noun} />}
            {showWelcome && <WelcomePanel state={welcome} amount={welcomeAmount} hours={offers.welcome.hours} noun={noun} />}
          </div>


          {sizes.length > 0 && (
            <nav aria-label={p.range?.axis1Name ?? 'Size'} className="flex flex-col gap-3 pt-5">
              <span className="text-[15px] font-semibold">{p.range?.axis1Name ?? 'Size'}</span>
              <ul className="grid grid-cols-2 gap-2">
                {sizes.map((s) => {
                  const drawing = plans[s.slug]
                  return (
                    <li key={s.label}>
                      <Link
                        href={s.href}
                        aria-current={s.current ? 'page' : undefined}
                        onClick={s.current ? undefined : () => journey('option_select', { step: 'size', optionCode: toCode(s.label), variantId: variant?.id })}
                        className={cn(
                          'flex h-full min-h-[64px] items-center gap-3 rounded-2xl px-3 py-2 text-ink no-underline',
                          s.current ? 'border-2 border-velvet bg-gold-tint' : 'border border-line bg-white hover:border-velvet',
                        )}
                      >
                        {frame && (
                          <span className="flex w-12 shrink-0 items-end self-stretch py-1">
                            {drawing?.plan && <ScalePlan layout={drawing.plan} frame={frame} seats={drawing.seats} />}
                          </span>
                        )}
                        <span className="flex min-w-0 flex-col">
                          <span className="text-[15px] font-semibold leading-tight">{sizeLabel(s.label)}</span>
                          {s.price !== undefined && <span className="text-sm leading-tight text-slate"><PayAmount list={s.current ? price : s.price} excluded={p.offerTier === 'EXCLUDED'} /></span>}
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </nav>
          )}
          {/* Made to order, so any size or shape can be made (owner, 3 November 2026): the ads say so too. */}
          {p.madeToOrder && sizes.length > 0 && (
            <p className="pt-3 text-[14px] leading-snug text-slate">
              Need another size or shape? It’s made to order, so{' '}
              <WhatsAppButton
                message={`Hi Heartwell, could the ${p.range?.name ?? p.title} be made in another size or shape? ${SITE_URL}${productHref(p.slug, variant?.sku, fabric?.fabric.code)}`}
                context="product-size"
                productId={p.id}
                variantId={variant?.id}
                productName={p.title}
                className="font-semibold text-velvet"
              >
                ask us on WhatsApp
              </WhatsAppButton>
              .
            </p>
          )}

          {p.variants.length > 0 && (
            <fieldset className="mt-5 flex flex-col gap-3">
              <legend className="pb-3 text-[15px]">
                <span className="font-semibold">Colour: </span>
                <span className="text-slate">{fabric ? `${fabric.fabric.name}, ${fabric.collection.name}` : (variant?.colourName ?? 'As shown')}</span>
              </legend>
              <div className="flex flex-wrap gap-3">
                {p.variants.map((v) => (
                  <label
                    key={v.id}
                    title={v.colourName ?? undefined}
                    className={cn(
                      'flex size-12 cursor-pointer items-center justify-center rounded-full p-1 has-[:focus-visible]:shadow-[var(--shadow-focus)]',
                      !fabric && v.id === variant?.id ? 'ring-2 ring-velvet' : 'ring-1 ring-line',
                    )}
                  >
                    <input
                      type="radio"
                      name="colour"
                      className="sr-only"
                      checked={!fabric && v.id === variant?.id}
                      onChange={() => {
                        chosen.current = true
                        journey('option_select', { step: 'colour', optionCode: toCode(v.colourName ?? 'as_shown'), variantId: v.id })
                        setVariantId(v.id)
                        setFabric(null)
                        setFabricPicked(false)
                      }}
                    />
                    <span className="size-full rounded-full shadow-[inset_0_0_0_1px_rgba(34,23,26,.2)]" style={{ backgroundColor: v.colourHex ?? '#F5F1EF' }} />
                    <span className="sr-only">{v.colourName ?? v.sku}</span>
                  </label>
                ))}
              </div>

              {p.madeToOrder && fabricCount > 0 && (
                <div className="flex flex-col gap-3">
                  {fabric && (
                    <div className="flex items-center gap-3 rounded-2xl bg-gold-cream-tint p-3">
                      <FabricSwatch fabric={fabric.fabric} size={40} />
                      <p className="text-[15px] leading-snug">
                        <span className="font-semibold">Made in {option}.</span>{' '}
                        <span className="text-slate">The photo shows {variant?.colourName?.toLowerCase() ?? 'another colour'}.</span>
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    data-journey-cta="fabric-list"
                    onClick={() => setFabricsOpen(true)}
                    className="flex min-h-12 items-center gap-3 self-start rounded-full border border-line bg-white py-1.5 pl-2 pr-4 text-[15px] font-semibold text-velvet"
                  >
                    <span aria-hidden="true" className="flex">
                      {/* Light, middle and dark, never green, pink or orange (the owner's rule for the shop's own pages). */}
                      {homeSwatches(p.fabrics, 3).map((f, i) => (
                        <span key={f.code} className="pinked block size-[26px]" style={{ backgroundColor: f.hex, marginLeft: i ? -8 : 0 }} />
                      ))}
                    </span>
                    {fabric ? 'Change fabric' : `Or choose from ${fabricCount} fabrics`}
                  </button>
                </div>
              )}
            </fieldset>
          )}

          {backs.length > 0 && (
            <nav aria-label={p.range?.axis2Name ?? 'Style'} className="flex flex-col gap-3 pt-5">
              <span className="text-[15px] font-semibold">{p.range?.axis2Name ?? 'Style'}</span>
              <ul className="flex gap-1 rounded-full bg-stone p-1">
                {backs.map((b) => (
                  <li key={b.label} className="flex-1">
                    <Link
                      href={b.href}
                      aria-current={b.current ? 'page' : undefined}
                      onClick={b.current ? undefined : () => journey('option_select', { step: 'back_style', optionCode: toCode(b.label), variantId: variant?.id })}
                      className={cn(
                        'flex min-h-11 items-center justify-center rounded-full px-3 text-center text-[15px] font-semibold no-underline',
                        b.current ? 'bg-velvet text-white hover:text-white' : 'text-velvet',
                      )}
                    >
                      {sizeLabel(b.label)}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <div className="flex flex-col gap-3 pt-6">
            <button
              ref={addRef}
              type="button"
              onClick={addToBasket}
              disabled={!variant}
              className={buttonClasses({ variant: 'primary', block: true, className: 'metal metal-thin' })}
            >
              {variant ? 'Add to basket' : 'Not available to order online'}
            </button>
            <WhatsAppButton
              message={waMessage}
              context="product"
              productId={p.id}
              variantId={variant?.id}
              productName={p.title}
              className={buttonClasses({ variant: 'secondary', block: true })}
            >
              <WhatsAppGlyph />
              Ask about this {noun} on WhatsApp
            </WhatsAppButton>
            {/* For anyone who'd rather not start the chat (or whose WhatsApp won't open from the app they're in). */}
            <button
              type="button"
              onClick={() => openWhatsAppHelp({ mode: 'callback', web: null, reference: null, productName: p.title, context: 'product-callback', newTab: false })}
              className="min-h-11 self-center text-[15px] font-semibold text-velvet underline underline-offset-4"
            >
              Or leave your number and we’ll WhatsApp you
            </button>
            {variant && price < offers.minOrder && (
              <p className="flex items-start gap-2 text-[14px] leading-snug text-slate">
                <InfoIcon aria-hidden="true" size={18} className="mt-px shrink-0 text-velvet" />
                Orders start at {formatPrice(offers.minOrder)}, so add this {noun} to an order with another piece.
              </p>
            )}
          </div>

          {/* Run 6 (Loaf): paying, delivery and Christmas details after the choices and the buttons, all still here. */}
          <div className="flex flex-col gap-3 pt-6">
            {/* Run 28: "when would it come?" is the next question after the price, so it's answered straight under the buttons. */}
            {variant && <PostcodeCheck delivery={delivery} itemPrice={price - offerOff} />}
            {/*
              How it's paid: the full price, to the driver, in one payment. (A "To pay today £0" row stood above this until
              15 November 2026; the owner found customers read it as the first step of a payment plan.)
            */}
            <dl className="flex flex-col rounded-[14px] border border-line px-3.5 text-[15px]">
              {/* One term with two descriptions (the amount and how it's paid), so the list stays valid for screen readers. */}
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5">
                <dt className="font-semibold">Pay on delivery, in full</dt>
                <dd className="font-display text-[20px] leading-none">{formatPrice(price - offerOff)}</dd>
                <dd className="basis-full text-[13px] leading-snug text-slate">
                  One payment to the driver, in cash or by bank transfer, once it&rsquo;s in your room
                  {offerOff > 0 ? `, with ${offer.kind === 'event' && event ? `the ${event.copy.title}'s ${formatPrice(offerOff)}` : `your ${formatPrice(offerOff)} ${offer.kind === 'welcome' ? 'welcome offer' : 'offer'}`} taken off` : ''}. No deposit, no card, no
                  finance.
                </dd>
              </div>
            </dl>
            {variant && (
              <ChristmasDeliveryNote state={event} facts={offers.christmas} madeToOrder={p.madeToOrder}>
                <WhatsAppButton
                  message={`Hello Heartwell, can the ${p.title} be delivered before Christmas to my postcode?`}
                  context="christmas-delivery"
                  productId={p.id}
                  variantId={variant.id}
                  productName={p.title}
                >
                  Check Christmas delivery on WhatsApp
                </WhatsAppButton>
              </ChristmasDeliveryNote>
            )}
            {variant && <div className="flex flex-wrap gap-x-4 gap-y-1 text-[15px] font-semibold">
              {p.madeToOrder && fabricCount > 0 && <Link href="/fabric-samples">Order fabric samples</Link>}
              <WhatsAppButton message={waMessage} context="product-summary" productId={p.id} variantId={variant.id} productName={p.title}>
                Ask about this {noun}
              </WhatsAppButton>
            </div>}
            {!showWelcome && event === null && <OfferStrip amount={Math.min(adAmount, price)} noun={noun} code={offers.code} />}
          </div>

          {children}
        </div>
      </div>

      {/* The floating WhatsApp button asks about this piece, in the colour or fabric chosen (it steps aside for the buy bar's own). */}
      <WhatsAppTopic message={waMessage} context="sticky-product" productId={p.id} variantId={variant?.id} productName={p.title} />
      {variant && (
        <StickyBuyBar
          price={price - offerOff}
          list={price}
          referenceOk={p.referenceOk}
          excluded={p.offerTier === 'EXCLUDED'}
          onAdd={addToBasket}
          watch={addRef}
          name={heading.name}
          detail={[heading.detail, option].filter(Boolean).join(' · ') || null}
          whatsApp={{ message: waMessage, context: 'sticky-product', productId: p.id, variantId: variant.id, productName: p.title, noun }}
        />
      )}
      <AddedSheet item={added} offers={offers} onClose={() => setAdded(null)} />
      {p.madeToOrder && (
        <FabricSheet
          open={fabricsOpen}
          onClose={() => setFabricsOpen(false)}
          collections={p.fabrics}
          chosen={fabric}
          onChoose={(choice) => {
            chosen.current = true
            if (choice) journey('option_select', { step: 'fabric', optionCode: toCode(choice.fabric.code), variantId: variant?.id })
            setFabric(choice)
            setFabricPicked(true)
            setFabricsOpen(false)
          }}
          rangeName={p.range?.name ?? p.title}
        />
      )}
    </>
  )
}

'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { LockSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { ButtonLink } from '@/components/ui/Button'
import { TextArea, TextInput } from '@/components/ui/Field'
import { formatPrice } from '@/lib/format'
import { useBottomCover } from '@/lib/ui/bottom-cover'
import { BarWhatsApp } from '@/components/whatsapp/BarWhatsApp'
import { cn } from '@/lib/cn'
import { useBasket, rememberPostcode, reminderId } from '@/lib/basket/store'
import { OfferStrip } from '@/components/offer/OfferStrip'
import { useWelcome, WelcomeNote } from '@/components/offer/WelcomeOffer'
import { EventNote, useEvent } from '@/components/offer/EventOffer'
import { MinimumNote } from '@/components/checkout/MinimumNote'
import { shortOfMinimum, type ShopOffers } from '@/lib/offers/welcome'
import { isQaVisit, readConsent, sessionFbclid, touchForOrder, track, visitIds } from '@/lib/tracking/browser'
import { TRACKING } from '@/config/tracking'
import { useHydrated } from '@/lib/basket/use-hydrated'
import { deliveryLines, floorName, quoteDelivery, type DeliverySettings } from '@/lib/delivery/pricing'
import { areaForPostcode, chargeRange } from '@/lib/delivery/areas'
import { deliveryDaysText, formatDeliveryDate, isNoDeliveryDay } from '@/lib/delivery/window'
import type { AreaDelivery } from '@/lib/product/types'
import { PROMISES } from '@/config/promises'
import { PAUSED, PAUSED_TEXT } from '@/config/paused'
import { formatUkPhone, isUkPhone, phoneProblem } from '@/lib/checkout/phone'
import { emailSuggestion } from '@/lib/checkout/email-typos'
import type { PlainError } from '@/lib/checkout/order'
import { PayRows } from '@/components/checkout/PayRows'
import { refreshBasket } from '../basket/actions'
import { journey, toCode } from '@/lib/journey/browser'
import { fieldCategoryFor } from '@/lib/journey/taxonomy'
import { clearSubmissionKey, submissionKey } from '@/lib/checkout/submission-key'
import { placeOrder, quoteCheckout, saveBasketReminder, type CheckoutQuote } from './actions'
import { AddressStep, type AddressValue } from './AddressStep'

interface Props {
  settings: DeliverySettings
  windowLabel: string
  earliestDate: string
  latestDate: string
  /** The mainland areas that pay a delivery charge, with today's window and first day. */
  areas: AreaDelivery[]
  noDeliveryDays: number[]
  lookupAvailable: boolean
  /** The welcome offer and the minimum order. */
  offers: ShopOffers
}

type FieldKey = NonNullable<PlainError['field']>

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function CheckoutForm({ settings, windowLabel, earliestDate, latestDate, areas, noDeliveryDays, lookupAvailable, offers }: Props) {
  const router = useRouter()
  const basket = useBasket()
  const hydrated = useHydrated()
  const welcome = useWelcome(offers.welcome.enabled)
  const id = useId()

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  // "Did you mean …@gmail.com?", worked out when they leave the email field.
  const [emailHint, setEmailHint] = useState<string | null>(null)
  const [address, setAddress] = useState<AddressValue>({ postcode: '', outcome: { kind: 'empty' }, line: '' })
  const [floor, setFloor] = useState(0)
  const [hasLift, setHasLift] = useState(false)
  const [assembly, setAssembly] = useState(false)
  const [removal, setRemoval] = useState(false)
  const [removalSeats, setRemovalSeats] = useState(settings.removal_default_seats)
  // Ticking it while removal is paused shows the apology and adds nothing to the order.
  const removalOn = removal && !PAUSED.removal
  const [preferredDate, setPreferredDate] = useState('')
  // Run 23.1: the two folds are opened and closed by the shopper, and opened by the page when
  // something inside needs fixing; never closed by the page while someone is using them.
  const [extrasOpen, setExtrasOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [quoteRound, setQuoteRound] = useState(0)
  const [notes, setNotes] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [code, setCode] = useState('')
  const [reminder, setReminder] = useState(false)
  const [website, setWebsite] = useState('')

  const [quote, setQuote] = useState<{ key: string; value: CheckoutQuote } | null>(null)
  const [quoteError, setQuoteError] = useState<PlainError | null>(null)
  const submitting = useRef(false)
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState<PlainError | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldKey, string>>>({})
  const errorRef = useRef<HTMLDivElement>(null)
  const refreshed = useRef(false)

  // Once per visit: bring basket prices and availability up to date.
  useEffect(() => {
    if (!hydrated || refreshed.current || basket.lines.length === 0) return
    refreshed.current = true
    refreshBasket(basket.lines.map(({ id: lineId, variantId, materialId }) => ({ id: lineId, variantId, materialId })))
      .then((res) => {
        if (res.ok) basket.refresh(res.views)
      })
      .catch(() => {})
  }, [hydrated, basket])

  // InitiateCheckout, once per visit to the checkout page.
  const begun = useRef(false)
  useEffect(() => {
    if (!hydrated || begun.current || basket.lines.length === 0) return
    begun.current = true
    journey('checkout_step', { step: 'start' })
    track('InitiateCheckout', { contents: basket.lines.map((l) => ({ id: l.variantId, quantity: l.quantity, item_price: l.view.unitPrice })), value: basket.subtotal })
  }, [hydrated, basket.lines, basket.subtotal])

  // Run 6 recovery: the pinned Place order bar (phones) keeps the page and the WhatsApp button clear of it.
  const placeBar = useRef<HTMLDivElement>(null)
  useBottomCover('checkout-bar', placeBar, hydrated && basket.lines.length > 0)
  const items = useMemo(() => basket.lines.map((l) => ({ id: l.id, variantId: l.variantId, materialId: l.materialId, quantity: l.quantity })), [basket.lines])
  const extras = useMemo(() => ({ floor, hasLift: floor > 0 && hasLift, assembly, removal: removalOn, removalSeats: removalOn ? removalSeats : null }), [floor, hasLift, assembly, removalOn, removalSeats])
  const canOrderHere = address.outcome.kind === 'mainland' || address.outcome.kind === 'depends'
  // A charged area's price and slower window, once the postcode is known; the database adds the same charge.
  const area = canOrderHere ? areaForPostcode(address.postcode, areas) : null
  const quotePostcode = canOrderHere ? address.postcode : undefined
  const quoteInput = useMemo(() => ({ items, extras, promotionCode: code || undefined, postcode: quotePostcode }), [items, extras, code, quotePostcode])
  const quoteKey = JSON.stringify(quoteInput)
  const quoteIsCurrent = quote?.key === quoteKey

  // The database's price for exactly this basket and these extras (debounced).
  useEffect(() => {
    if (!hydrated || items.length === 0) return
    const timer = window.setTimeout(() => {
      setQuoteError(null)
      quoteCheckout(quoteInput)
        .then((res) => {
          if (res.ok) {
            setQuote({ key: quoteKey, value: res.quote })
            setQuoteError(null)
          } else setQuoteError(res.error)
        })
        .catch(() => setQuoteError({ code: 'NETWORK', message: 'We couldn’t reach the shop to check prices. Please check your connection.' }))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [hydrated, items.length, quoteInput, quoteKey, quoteRound])

  // Instant figures while the database's answer is on its way.
  const local = quoteDelivery({ floor, hasLift, assembly, removal: removalOn, removalSeats }, settings)
  const subtotal = basket.subtotal
  const shown = quoteIsCurrent && quote ? quote.value : null
  // Run 23.1: the basket's own line prices add up to the server's items total (no price moved).
  const lineFiguresMatch = !shown || Math.abs(shown.itemsSubtotal - subtotal) < 0.005
  const total = shown ? shown.total : subtotal + local.total + (area?.charge ?? 0)
  const areaFee = shown ? shown.delivery.areaFee : (area?.charge ?? 0)
  const areaName = shown ? shown.delivery.areaName : (area?.name ?? null)
  const firstDay = area?.earliestDate ?? earliestDate
  const lines = deliveryLines(shown ? shown.delivery : local, settings)
  const madeToOrder = basket.lines.some((l) => l.view.madeToOrder || l.materialId !== null)
  const basketSummary = basket.lines.map((l) => `${l.quantity} x ${l.view.title} (${l.view.option})`).join('; ')
  // The database's own minimum once it has priced the basket; the page's figures until then.
  const minimum = shown ? shown.minimumOrder : offers.minOrder
  const short = shortOfMinimum(shown ? shown.itemsSubtotal : subtotal, minimum)
  const event = useEvent(offers.event)
  const eventApplies = shown?.offerSource === 'event'
  const welcomeApplies = !event && (shown ? shown.offerSource === 'welcome' : welcome.kind !== 'none')
  // eventApplies comes from the database's own quote (the visitor's live window).
  const offerLabel =
    eventApplies && event
      ? `${event.copy.title} (${shown?.eventUnits ?? 0} × ${formatPrice(event.amount)})`
      : shown?.offerSource === 'welcome'
      ? 'Welcome offer'
      : shown?.promotionCode
        ? `Offer (${shown.promotionCode})`
        : shown?.offerSource === 'paid_entitlement'
          ? 'Your offer'
          : 'Offer'

  const leadSent = useRef(false)
  const saveReminder = (opt: boolean) => {
    if (!opt) return
    const reminder = reminderId(true)
    if (!reminder) return
    void saveBasketReminder({
      reminderId: reminder,
      email: EMAIL.test(email.trim()) ? email.trim() : '',
      phone,
      emailOptIn: EMAIL.test(email.trim()),
      whatsAppOptIn: isUkPhone(phone),
      name,
      basket: basket.lines.map((l) => ({ title: l.view.title, option: l.view.option, quantity: l.quantity, slug: l.view.slug })),
    })
      .then((r) => {
        // A reminder opt-in is a Lead, counted once per checkout visit.
        if (r.ok && !leadSent.current) {
          leadSent.current = true
          track('Lead', { contentName: 'Basket reminder', value: basket.subtotal })
        }
      })
      .catch(() => {})
  }

  /** OrderPlaced (a funnel step; the Purchase comes from the server once they confirm), with Meta's advanced matching. */
  const orderPlaced = (value: number) => {
    if (window.__hwTracking?.pixel && readConsent().marketing && window.fbq && TRACKING.metaPixelId) {
      // The Pixel hashes these in the browser before anything leaves it.
      const parts = name.trim().split(/\s+/)
      const digits = phone.replace(/\D/g, '')
      window.fbq('init', TRACKING.metaPixelId, {
        em: email.trim().toLowerCase() || undefined,
        ph: digits ? digits.replace(/^0/, '44') : undefined,
        fn: parts[0]?.toLowerCase() || undefined,
        ln: parts.length > 1 ? parts[parts.length - 1]!.toLowerCase() : undefined,
        zp: address.postcode.replace(/\s+/g, '').toLowerCase() || undefined,
        country: 'gb',
        external_id: visitIds()?.visitorId,
      })
    }
    track('OrderPlaced', { contents: basket.lines.map((l) => ({ id: l.variantId, quantity: l.quantity, item_price: l.view.unitPrice })), value })
  }

  /** Why this preferred day can't be had, or null. Blank is fine: we agree a day when we ring. */
  const preferredDateProblem = (value: string): string | null => {
    if (!value) return null
    if (isNoDeliveryDay(value, noDeliveryDays)) return `${deliveryDaysText(noDeliveryDays)} Please pick another day.`
    if (value < firstDay) return `The first day we can deliver${area ? ` to ${area.name}` : ''} is ${formatDeliveryDate(firstDay)}.`
    return null
  }

  const validate = (): Partial<Record<FieldKey, string>> => {
    const e: Partial<Record<FieldKey, string>> = {}
    if (name.trim().length < 2) e.name = 'Please enter your full name.'
    const phoneIssue = phoneProblem(phone)
    if (phoneIssue) e.phone = phoneIssue
    if (email.trim() && !EMAIL.test(email.trim())) e.email = 'Please check your email address.'
    if (!canOrderHere) e.postcode = address.outcome.kind === 'quote' ? 'This postcode needs a delivery quote.' : 'Please enter your full postcode, so we can check delivery.'
    else if (address.line.trim().length < 5) e.address = 'Please choose or type your address.'
    const dateProblem = preferredDateProblem(preferredDate)
    if (dateProblem) e.date = dateProblem
    return e
  }

  const submit = async () => {
    if (submitting.current) return
    setError(null)
    const e = validate()
    setFieldErrors(e)
    if (e.date) setExtrasOpen(true)
    journey('place_order', { outcome: 'attempted' })
    if (Object.keys(e).length) {
      // Journeys: which kinds of field failed, never what was typed.
      for (const k of Object.keys(e)) {
        const missing = (k === 'phone' && !phone.trim()) ||
          (k === 'name' && !name.trim()) ||
          (k === 'postcode' && !address.postcode.trim())
        journey('validation_error', {
          fieldCategory: fieldCategoryFor(k),
          errorCode: missing ? 'required' : 'check_failed',
          section: 'checkout',
        })
      }
      setError({ code: 'BAD_INPUT', message: 'Please check the highlighted details.' })
      // Run 6 recovery: take the shopper straight to the first field that needs them.
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>('form[data-journey-form="checkout"] [id$="-error"]')
        const field = first?.parentElement?.querySelector<HTMLElement>('input, select, textarea')
        if (field) {
          field.scrollIntoView({ block: 'center', behavior: 'smooth' })
          field.focus({ preventScroll: true })
        } else errorRef.current?.focus()
      })
      return
    }
    if (!shown) {
      setError(quoteError ?? { code: 'QUOTING', message: 'Just checking the latest prices. Please try again in a moment.' })
      errorRef.current?.focus()
      return
    }
    if (shown.belowMinimum) {
      journey('place_order', { outcome: 'failed', errorCode: 'below_minimum' })
      setError({ code: 'BELOW_MINIMUM', field: 'basket', message: `Orders start at ${formatPrice(shown.minimumOrder)}. Please add another piece to your basket.` })
      errorRef.current?.focus()
      return
    }
    submitting.current = true
    setPlacing(true)
    // Run 23.2: checkout never asks for or changes the cookie choice; the order follows whatever the shopper already chose.
    rememberPostcode(address.postcode)
    // The same basket and details carry the same key, so pressing again after a
    // lost connection shows the order already made, never a second one.
    const key = submissionKey([quoteInput, name, phone, email.trim(), address.postcode, address.line, preferredDate, notes, shown.total])
    const res = await placeOrder({
      ...quoteInput,
      submissionKey: key,
      name,
      phone,
      email: email.trim(),
      postcode: address.postcode,
      shippingAddress: address.line,
      preferredDate,
      notes,
      expectedTotal: shown.total,
      visitor: visitIds(),
      reminderId: reminderId(),
      website,
      attribution: { touch: touchForOrder(), fbclid: sessionFbclid()?.fbclid ?? null },
      qa: isQaVisit(),
    }).catch(() => ({ ok: false as const, error: { code: 'NETWORK', message: 'We lost the connection before we could confirm your order. Please press the button again. If it already went through, you’ll see that order, not a second one.' } as PlainError }))
    if (res.ok) {
      journey('place_order', { outcome: 'saved' })
      orderPlaced(shown.total)
      clearSubmissionKey()
      basket.clear()
      router.push(`/order/${res.id}`)
      return
    }
    submitting.current = false
    setPlacing(false)
    journey('place_order', { outcome: 'failed', errorCode: toCode(res.error.code) })
    setError(res.error)
    if (res.error.field) setFieldErrors({ [res.error.field]: res.error.message })
    if (res.error.code === 'PRICE_MISMATCH') setQuote(null)
    errorRef.current?.focus()
  }

  // A screen-tall space while the basket is read from the device, and for an
  // empty basket, so the footer never jumps into view (no layout shift).
  if (!hydrated) return <div className="min-h-svh" aria-busy="true" />

  if (basket.lines.length === 0) {
    return (
      <div className="flex min-h-svh flex-col items-start gap-4">
        <p className="text-[17px] text-slate">Your basket is empty.</p>
        <ButtonLink href="/sofas">Shop sofas</ButtonLink>
      </div>
    )
  }

  const err = (k: FieldKey) => fieldErrors[k]
  const describedBy = (k: FieldKey, help?: string) => [help, err(k) ? `${id}-${k}-error` : null].filter(Boolean).join(' ') || undefined
  const sectionClass = 'flex flex-col gap-3.5 rounded-[var(--radius-card)] border border-line-soft bg-white p-4 lg:gap-4 lg:p-6'

  return (
    <form
      noValidate
      data-journey-form="checkout"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-10"
    >
      <div className="flex flex-col gap-4 lg:gap-6">
        {/* Run 23: on a phone, what is being ordered and what is paid sit above the first field.
            (On larger screens the order panel beside the form already shows both.) */}
        <section aria-label="You're ordering" data-checkout-top="" className="rounded-[var(--radius-card)] border border-line-soft bg-white p-3 lg:hidden">
          <ul className="flex flex-col gap-2">
            {basket.lines.map((l) => (
              <li key={l.id} className="flex items-center gap-3">
                <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-stone ring-1 ring-line">
                  {l.view.image && <Image src={l.view.image} alt="" width={48} height={48} className="size-full object-cover" />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col text-[15px] leading-snug">
                  <span className="font-semibold break-words">
                    {l.quantity > 1 ? `${l.quantity} × ` : ''}
                    {l.view.title}
                  </span>
                  <span className="text-sm text-slate break-words">
                    {isThreePlusTwo(l.view.title, l.view.option) ? 'Both sofas included · ' : ''}
                    {l.view.option}
                  </span>
                </span>
                {/* Run 23.1: list price, labelled. The quote gives the order's saving, not each line's, so
                    the saving is shown once below; a line's figure is hidden if the server's items total
                    no longer matches the basket's (a price changed), rather than show an old price. */}
                {lineFiguresMatch && (
                  <span className="flex shrink-0 flex-col items-end leading-tight">
                    <span className="font-display text-[17px]">{formatPrice(l.view.unitPrice * l.quantity)}</span>
                    {shown && shown.discountAmount > 0 && <span className="text-xs text-slate">before savings</span>}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 flex items-center justify-between gap-3 border-t border-line-soft pt-2 leading-tight">
            <span className="text-sm font-semibold">To pay on delivery</span>
            {shown ? (
              <span className="font-display text-[20px]">{formatPrice(total)}</span>
            ) : quoteError ? (
              <button type="button" onClick={() => setQuoteRound((n) => n + 1)} className="min-h-11 text-sm font-semibold text-velvet underline underline-offset-4">
                Price check failed · Try again
              </button>
            ) : (
              <span className="text-sm text-slate">Checking today’s price…</span>
            )}
          </p>
          {shown && !lineFiguresMatch && <p className="mt-1 text-sm text-slate">Items {formatPrice(shown.itemsSubtotal)} at today’s prices</p>}
          {shown && shown.discountAmount > 0 && (
            <p className="mt-1 text-sm text-velvet">
              Includes {offerLabel.toLowerCase()}: −{formatPrice(shown.discountAmount)}
            </p>
          )}
        </section>
        <div ref={errorRef} tabIndex={-1} className="outline-none">
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-[var(--radius-field)] border-2 border-error bg-white p-4 text-[15px] font-semibold text-error">
              <WarningCircleIcon aria-hidden="true" size={22} className="shrink-0" />
              {error.message}
            </p>
          )}
        </div>

        <fieldset className={sectionClass}>
          <Legend>Delivery address</Legend>
          <AddressStep
            value={address}
            onChange={(v) => {
              setAddress(v)
              setFieldErrors((f) => ({ ...f, postcode: undefined, address: undefined }))
            }}
            lookupAvailable={lookupAvailable}
            error={err('postcode') ?? err('address') ?? null}
            basketSummary={basketSummary}
            deliveryNote={canOrderHere ? (area ? `Delivery to ${area.name} is ${formatPrice(area.charge)}, usually ${area.windowLabel}.` : `Free delivery to ${address.postcode}.`) : null}
          />
        </fieldset>

        <fieldset className={sectionClass}>
          <Legend>Your details</Legend>
          <Field label="Full name" id={`${id}-name`} error={err('name')} errorId={`${id}-name-error`}>
            <TextInput
              id={`${id}-name`}
              autoComplete="name"
              autoCapitalize="words"
              spellCheck={false}
              enterKeyHint="next"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={!!err('name') || undefined}
              aria-describedby={describedBy('name')}
            />
          </Field>
          <Field label="Mobile number" help="We ring it to book your delivery day." helpId={`${id}-phone-help`} id={`${id}-phone`} error={err('phone')} errorId={`${id}-phone-error`}>
            <TextInput
              id={`${id}-phone`}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              enterKeyHint="next"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value)
                if (err('phone') && isUkPhone(e.target.value)) setFieldErrors((f) => ({ ...f, phone: undefined }))
              }}
              onBlur={() => {
                // Checked as soon as they leave the field, and shown back spaced out (07700 900123) so a slip is easy to spot.
                if (phone.trim()) {
                  const problem = phoneProblem(phone)
                  setFieldErrors((f) => ({ ...f, phone: problem ?? undefined }))
                  if (!problem) setPhone(formatUkPhone(phone))
                }
                if (reminder) saveReminder(true)
              }}
              aria-invalid={!!err('phone') || undefined}
              aria-describedby={describedBy('phone', `${id}-phone-help`)}
            />
          </Field>
          <Field
            label="Email"
            optional
            help="For your order details and confirmation link."
            helpId={`${id}-email-help`}
            id={`${id}-email`}
            error={err('email')}
            errorId={`${id}-email-error`}
          >
            <TextInput
              id={`${id}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                setEmailHint(null)
              }}
              onBlur={() => {
                setEmailHint(emailSuggestion(email))
                if (reminder) saveReminder(true)
              }}
              aria-invalid={!!err('email') || undefined}
              aria-describedby={describedBy('email', `${id}-email-help`)}
            />
            {emailHint && (
              <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px]">
                <span>
                  Did you mean <strong className="font-semibold">{emailHint}</strong>?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(emailHint)
                    setEmailHint(null)
                  }}
                  className="min-h-11 font-semibold text-velvet underline underline-offset-4"
                >
                  Yes, use that
                </button>
              </p>
            )}
          </Field>
        </fieldset>

        <fieldset className={sectionClass} disabled={!canOrderHere && address.outcome.kind === 'quote'}>
          <Legend>Delivery</Legend>
          <p className="text-[14px] leading-snug text-slate">
            {area
              ? `Delivery to ${area.name} is ${formatPrice(area.charge)}, to the ground floor. Orders there take ${area.minWorkingDays} to ${area.maxWorkingDays} working days, so most arrive ${area.windowLabel}; we ring to book the day.`
              : canOrderHere
                ? `Free to the ground floor at your postcode. Most orders arrive ${windowLabel}; we ring to book the day.`
                : `Free to the ground floor for most of mainland Britain${areas.length ? `; ${PROMISES.delivery.chargedAreas} pay ${chargeRange(areas)}` : ''}. Most orders arrive ${windowLabel}; we ring to book the day.`}{' '}
            {deliveryDaysText(noDeliveryDays)}
          </p>
          {/* Run 23: stairs, assembly, removal and a preferred day are optional, so they wait behind
              one line (they open by themselves when one is chosen or needs fixing). */}
          <details className="group" open={extrasOpen} onToggle={(e) => setExtrasOpen(e.currentTarget.open)}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-velvet [&::-webkit-details-marker]:hidden">
              <span>
                Stairs, assembly, old sofa or a preferred day
                <span className="block text-sm font-normal text-slate">
                  {lines.length > 0 || preferredDate
                    ? [...lines.map((l) => `${l.label} ${formatPrice(l.amount)}`), preferredDate ? `Day asked for: ${preferredDate.split('-').reverse().join('/')}` : null].filter(Boolean).join(' · ')
                    : canOrderHere && !areaFee
                      ? 'Optional. Ground-floor delivery is free at your postcode.'
                      : 'Optional.'}
                </span>
              </span>
              <span aria-hidden="true" className="transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <div className="flex flex-col gap-3.5 pt-3">
          <Field label="Which floor is the room on?" id={`${id}-floor`}>
            <select
              id={`${id}-floor`}
              value={floor}
              onChange={(e) => setFloor(Number(e.target.value))}
              className="min-h-[54px] w-full rounded-[var(--radius-field)] border-[1.5px] border-field bg-white px-3.5 text-ink focus:border-velvet focus:outline-none"
            >
              {Array.from({ length: settings.max_floor + 1 }, (_, f) => (
                <option key={f} value={f}>
                  {floorName(f)}
                  {f === 0 ? ' (free)' : ''}
                </option>
              ))}
            </select>
          </Field>
          {floor > 0 && (
            <Check id={`${id}-lift`} checked={hasLift} onChange={setHasLift} label="There’s a lift we can use" hint={`With a lift, any floor is ${formatPrice(settings.upstairs_first_floor)}.`} />
          )}
          <Check id={`${id}-asm`} checked={assembly} onChange={setAssembly} label={`Assemble it in my room (${formatPrice(settings.assembly_fee)})`} />
          <Check id={`${id}-rem`} checked={removal} onChange={setRemoval} label={`Take my old sofa away (${formatPrice(settings.removal_per_seat)} a seat)`} />
          {removal && PAUSED.removal && (
            <p role="status" className="flex items-start gap-2 rounded-[var(--radius-field)] bg-stone p-3 text-[15px] leading-snug">
              <WarningCircleIcon aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-velvet" />
              {PAUSED_TEXT.removal}
            </p>
          )}
          {removalOn && (
            <Field label="How many seats is your old sofa?" id={`${id}-seats`}>
              <select
                id={`${id}-seats`}
                value={removalSeats}
                onChange={(e) => setRemovalSeats(Number(e.target.value))}
                className="min-h-[54px] w-full rounded-[var(--radius-field)] border-[1.5px] border-field bg-white px-3.5 text-ink focus:border-velvet focus:outline-none"
              >
                {Array.from({ length: settings.removal_max_seats - settings.removal_min_seats + 1 }, (_, i) => settings.removal_min_seats + i).map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'seat' : 'seats'} ({formatPrice(n * settings.removal_per_seat)})
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Preferred delivery day" optional help={`We’ll ring to agree the day either way. ${deliveryDaysText(noDeliveryDays)}`} helpId={`${id}-date-help`} id={`${id}-date`} error={err('date')} errorId={`${id}-date-error`}>
            <TextInput
              id={`${id}-date`}
              type="date"
              min={firstDay}
              max={latestDate}
              value={preferredDate}
              onChange={(e) => {
                setPreferredDate(e.target.value)
                setFieldErrors((f) => ({ ...f, date: preferredDateProblem(e.target.value) ?? undefined }))
              }}
              aria-invalid={!!err('date') || undefined}
              aria-describedby={describedBy('date', `${id}-date-help`)}
            />
          </Field>
            </div>
          </details>
        </fieldset>

        <fieldset className={sectionClass}>
          <Legend>Anything else?</Legend>
          {/* Run 6 recovery: optional, so folded until wanted (opens by itself if a note was already typed). */}
          <details className="group" open={notesOpen} onToggle={(e) => setNotesOpen(e.currentTarget.open)}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[15px] font-semibold text-velvet [&::-webkit-details-marker]:hidden">
              Add a note for the drivers (optional)
              <span aria-hidden="true" className="transition-transform group-open:rotate-45">+</span>
            </summary>
            <Field label="Delivery notes" optional help="Parking, steps, a tight turn on the stairs: anything that helps the drivers." helpId={`${id}-notes-help`} id={`${id}-notes`}>
              <TextArea id={`${id}-notes`} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} aria-describedby={`${id}-notes-help`} />
            </Field>
          </details>
          {event && <EventNote state={event} units={eventApplies ? (shown?.eventUnits ?? 0) : 0} />}
          {welcomeApplies && <WelcomeNote state={welcome} amount={offers.welcome.amount} hours={offers.welcome.hours} applied />}
          {shown?.offerSource === 'paid_entitlement' && shown.discountAmount > 0 && code === '' ? (
            <OfferStrip amount={shown.discountAmount} atCheckout />
          ) : (
            <details className="group" open={code !== ''}>
              <summary className="cursor-pointer list-none text-[15px] font-semibold text-velvet [&::-webkit-details-marker]:hidden">Have an offer code?</summary>
              <div className="flex gap-2 pt-3">
                <label htmlFor={`${id}-code`} className="sr-only">
                  Offer code
                </label>
                <TextInput id={`${id}-code`} value={codeInput} onChange={(e) => setCodeInput(e.target.value)} autoCapitalize="characters" spellCheck={false} className="min-w-0 flex-1 uppercase" />
                <button type="button" onClick={() => setCode(codeInput.trim().toUpperCase())} className="min-h-[54px] shrink-0 rounded-[var(--radius-field)] border-[1.5px] border-velvet px-5 font-semibold text-velvet">
                  Apply
                </button>
              </div>
              {code && shown && (
                <p role="status" className={cn('pt-2 text-[15px]', shown.codeValid ? 'text-ink' : 'font-semibold text-error')}>
                  {!shown.codeValid
                    ? `We don’t recognise ${code}${event ? '' : ', or it isn’t on at the moment'}. Please check it.`
                    : event && eventApplies
                      ? `${code} recognised: your ${event.copy.title} offer is already taken off, ${formatPrice(shown.discountAmount)} in all. Codes don’t add more: one offer per piece.`
                    : event
                      ? `${code} is recognised, but your 14-day offer isn’t live on this browser, so there’s nothing to take off. Message us on WhatsApp if you think that’s wrong.`
                    : shown.codeAmount === 0
                      ? `${code} is valid, but doesn’t apply to the pieces in your basket.`
                      : shown.offerSource === 'welcome'
                        ? `${code} takes ${formatPrice(shown.codeAmount)} off, and your welcome offer takes off more, so we’ve kept that. One offer per order.`
                        : `${code} applied: ${formatPrice(shown.discountAmount)} off.`}
                </p>
              )}
            </details>
          )}
          <Check
            id={`${id}-remind`}
            checked={reminder}
            onChange={(v) => {
              setReminder(v)
              saveReminder(v)
            }}
            label="If I don’t finish, remind me about my basket"
            hint="By email or WhatsApp, using the details above. We keep it for 90 days at most."
          />
          <div aria-hidden="true" className="absolute left-[-9999px] h-px w-px overflow-hidden">
            <label htmlFor={`${id}-website`}>Website</label>
            <input id={`${id}-website`} tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>
        </fieldset>
        {/* Run 6 recovery: on phones the Place order button rides at the bottom with the total; missing details turn red and the page goes to the first one. */}
        {hydrated && basket.lines.length > 0 && (
          <div ref={placeBar} data-buy-bar="mobile" style={{ bottom: 'var(--hw-consent-h, 0px)' }} className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-line bg-white px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-8px_24px_rgb(34_23_26/0.1)] lg:hidden">
            <span className="flex shrink-0 flex-col leading-tight">
              <span className="text-[11px] text-slate">To pay on delivery</span>
              <span className="font-display text-[20px] text-ink">{formatPrice(total)}</span>
            </span>
            <BarWhatsApp message={`Hello Heartwell, I have a question about my order: ${basketSummary}.`} context="checkout-bar" label="Ask about your order on WhatsApp" />
            <button
              type="submit"
              disabled={placing || address.outcome.kind === 'quote' || short > 0}
              className="metal metal-thin min-h-[52px] flex-1 rounded-full bg-velvet-sheen px-5 text-[16px] font-semibold text-white disabled:bg-none disabled:bg-line-soft disabled:text-slate"
            >
              {placing ? 'Placing your order…' : 'Place order'}
            </button>
          </div>
        )}
      </div>

      <section aria-labelledby={`${id}-summary`} className="hw-panel flex flex-col gap-4 px-5 py-6 lg:sticky lg:top-6 lg:px-7 lg:py-7">
        <h2 id={`${id}-summary`} className="text-[26px] leading-tight">
          Your order
        </h2>
        <ul className="flex flex-col gap-3">
          {basket.lines.map((l) => (
            <li key={l.id} className="flex gap-3">
              <span className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-line">
                {l.view.image && <Image src={l.view.image} alt="" width={64} height={64} className="size-full object-cover" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col text-[15px] leading-snug">
                <span className="font-semibold">
                  {l.quantity > 1 ? `${l.quantity} × ` : ''}
                  {l.view.title}
                </span>
                <span className="text-sm text-slate">{l.view.option}</span>
              </span>
              <span className="shrink-0 font-display text-[17px]">{formatPrice(l.view.unitPrice * l.quantity)}</span>
            </li>
          ))}
        </ul>
        <Link href="/basket" className="self-start text-sm font-semibold">
          Change basket
        </Link>
        <dl className="flex flex-col gap-1.5 border-t border-line pt-3 text-[15px]">
          <Row label="Items" value={formatPrice(shown ? shown.itemsSubtotal : subtotal)} />
          {shown && shown.discountAmount > 0 && <Row label={offerLabel} value={`−${formatPrice(shown.discountAmount)}`} />}
          {areaFee > 0 ? <Row label={`Delivery to ${areaName ?? 'your area'}`} value={formatPrice(areaFee)} /> : <Row label="Delivery" value="Free" accent />}
          {lines.map((l) => (
            <Row key={l.key} label={l.detail ? `${l.label} (${l.detail})` : l.label} value={formatPrice(l.amount)} />
          ))}
          <PayRows total={total} from={shown && shown.discountAmount > 0 ? total + shown.discountAmount : undefined} className="mt-1" />
        </dl>
        <p className="text-sm text-slate" aria-live="polite">
          {quoteIsCurrent ? 'Cash or bank transfer to the driver, once it’s in your room.' : quoteError ? quoteError.message : 'Checking the latest prices…'}
        </p>
        {madeToOrder && (
          <p className="rounded-[var(--radius-field)] bg-white p-3 text-sm leading-snug">
            Standard catalogue orders have a 14-day change-of-mind period, including standard fabric choices.
          </p>
        )}
        {short > 0 && (
          <div className="flex flex-col gap-2">
            <MinimumNote short={short} minimum={minimum} subtotal={shown ? shown.itemsSubtotal : subtotal} />
            <Link href="/sofas" className="self-start text-sm font-semibold">
              Add another piece
            </Link>
          </div>
        )}
        {isUkPhone(phone) && (
          <p className="text-[15px] leading-snug">
            We’ll ring you on <strong className="font-semibold">{formatUkPhone(phone)}</strong> to book delivery.{' '}
            <button type="button" onClick={() => document.getElementById(`${id}-phone`)?.focus()} className="font-semibold text-velvet underline underline-offset-4">
              Not right? Change it
            </button>
          </p>
        )}
        <button
          type="submit"
          disabled={placing || address.outcome.kind === 'quote' || short > 0}
          className="metal metal-thin hidden min-h-14 w-full items-center justify-center gap-2 rounded-full bg-velvet-sheen px-6 text-[17px] lg:flex font-semibold text-white disabled:bg-none disabled:bg-line-soft disabled:text-slate"
        >
          <LockSimpleIcon aria-hidden="true" size={20} />
          {placing ? 'Placing your order…' : 'Place order: pay on delivery'}
        </button>
        <p className="text-[13px] leading-snug text-slate">
          See <Link href="/delivery-and-returns#returns">returns and transport costs</Link> before ordering. On the next page, ask us for confirmation on WhatsApp: we send back
          your details, you reply to confirm, and we ring to arrange delivery. By placing your order you agree to our <Link href="/terms">terms</Link>.
        </p>
      </section>
    </form>
  )
}

/** Run 23.1: only an explicit 3+2 (a three-seater and a two-seater) is "both sofas". A "set" can be a
 *  corner, a chair and a footstool, so the word alone proves nothing. */
const isThreePlusTwo = (title: string, option: string) => /\b3\s*\+\s*2\b/.test(`${title} ${option}`)

function Field({
  label,
  id,
  help,
  helpId,
  error,
  errorId,
  optional,
  children,
}: {
  label: string
  id: string
  help?: string
  helpId?: string
  error?: string
  errorId?: string
  optional?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-base font-semibold">
        {label} {optional && <span className="font-normal text-slate">(optional)</span>}
      </label>
      {help && (
        <span id={helpId} className="text-sm text-slate">
          {help}
        </span>
      )}
      {children}
      {error && (
        <span id={errorId} className="text-[15px] font-semibold text-error">
          {error}
        </span>
      )}
    </div>
  )
}

function Check({ id, checked, onChange, label, hint }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-5 shrink-0 accent-velvet" aria-describedby={hint ? `${id}-hint` : undefined} />
      <label htmlFor={id} className="flex flex-col text-base">
        <span className="font-semibold">{label}</span>
        {hint && (
          <span id={`${id}-hint`} className="text-sm text-slate">
            {hint}
          </span>
        )}
      </label>
    </div>
  )
}

/** A section's heading: its number in gold (the same numbers as How paying works) and its name. */
function Legend({ children }: { children: React.ReactNode }) {
  // Run 6 recovery: plain headings; the page no longer numbers steps twice.
  return <legend className="float-left w-full font-display text-[21px] leading-tight lg:text-[24px]">{children}</legend>
}

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className={cn('shrink-0', accent && 'font-semibold text-velvet')}>{value}</dd>
    </div>
  )
}

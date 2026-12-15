'use client'

import { useId, useRef, useState, useEffect } from 'react'
import { useBottomCover } from '@/lib/ui/bottom-cover'
import { lockScroll } from '@/lib/ui/scroll-lock'
import Link from 'next/link'
import { Sheet } from '@/components/ui/Sheet'
import { buttonClasses } from '@/components/ui/Button'
import { saveConsent } from '@/lib/tracking/browser'
import { ACCEPT_ALL, ESSENTIAL_ONLY, type Consent, type ConsentChoice } from '@/lib/tracking/consent'
import { APP_ENV } from '@/config/env'
import { TRACKING } from '@/config/tracking'

/**
 * Run 19: where the cookie question appears. A centred card on browsing pages (home,
 * ranges, product pages), so it is seen and answered; the slim bar on the basket and
 * checkout, so buying is never blocked (and on the cookie and privacy pages, so the policy stays readable). Private pages never ask (Tracking.tsx).
 */
export const consentLayout = (path: string): 'modal' | 'bar' => (/^\/(basket|checkout|cookies|privacy)(\/|$)/.test(path) ? 'bar' : 'modal')

/** Whether this site asks the cookie question at all (no tags configured on live: nothing to ask). */
export const consentAskable = () => APP_ENV !== 'production' || Boolean(TRACKING.metaPixelId || TRACKING.ga4Id)

/** The centred cookie question (Run 19). Two equal one-tap answers (Run 23.2: the only two buttons; finer choices sit behind the small Cookie settings link); Escape means Essential only. */
export function ConsentModal({ onChoose }: { onChoose: () => void }) {
  const id = useId()
  const card = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const release = lockScroll()
    first.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      // Escape answers "Essential only" only when this card is the thing in front
      // (Run 19D: an Escape meant for another dialog used to record a choice silently).
      if (e.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return
        if (card.current && document.activeElement && document.activeElement !== document.body && !card.current.contains(document.activeElement)) return
        e.preventDefault()
        saveConsent(ESSENTIAL_ONLY)
        return
      }
      if (e.key !== 'Tab' || !card.current) return
      const items = [...card.current.querySelectorAll<HTMLElement>('button, a[href]')]
      if (items.length === 0) return
      const [head, tail] = [items[0]!, items[items.length - 1]!]
      if (e.shiftKey && document.activeElement === head) {
        e.preventDefault()
        tail.focus()
      } else if (!e.shiftKey && document.activeElement === tail) {
        e.preventDefault()
        head.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      release()
      returnTo?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div data-consent-banner="" className="fixed inset-0 z-[70] flex items-center justify-center bg-wine-deep/55 p-4 pb-[calc(16px+env(safe-area-inset-bottom))] print:hidden">
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        className="w-full max-w-[440px] overflow-hidden rounded-[18px] bg-white shadow-[var(--shadow-overlay)] ring-1 ring-gold/40"
      >
        <div className="flex items-center justify-between gap-3 bg-wine px-5 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/hw-logo-reversed-190.webp" alt="Heartwell" width={95} height={32} className="h-8 w-auto" />
          <span className="h-px flex-1 bg-gold-sheen opacity-70" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-3 px-5 pb-5 pt-4">
          <h2 id={`${id}-title`} className="font-display text-xl font-bold text-ink">
            Cookies on Heartwell
          </h2>
          <p id={`${id}-body`} className="text-[15px] leading-snug text-slate">
            Your basket and checkout always work. With your OK we also use optional cookies to measure visits (Google Analytics) and to see which Facebook and Instagram ads
            helped. You can change this any time in Cookie settings.
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button ref={first} type="button" onClick={() => saveConsent(ESSENTIAL_ONLY)} className={buttonClasses({ variant: 'secondary' })}>
              Essential only
            </button>
            <button type="button" onClick={() => saveConsent(ACCEPT_ALL)} className={buttonClasses({ variant: 'secondary' })}>
              Accept all
            </button>
          </div>
          <p className="text-center text-[14px] text-slate">
            <button type="button" onClick={onChoose} className="min-h-11 font-medium underline underline-offset-2">
              Cookie settings
            </button>
            <span aria-hidden="true"> · </span>
            <Link href="/cookies" className="font-semibold underline underline-offset-2">
              About cookies
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}

export function ConsentBanner({ onChoose }: { onChoose: () => void }) {
  const id = useId()
  const ref = useRef<HTMLElement>(null)
  useBottomCover('consent', ref, true)
  // Run 6 recovery: pinned bars (Add to basket, Go to checkout, Place order) sit just above the cookie question, never under it.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const set = () => root.style.setProperty('--hw-consent-h', `${el.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--hw-consent-h')
    }
  }, [])
  return (
    <section
      ref={ref}
      aria-labelledby={`${id}-title`}
      // Hidden before the first paint when a choice is already stored (see consentFlagScript).
      data-consent-banner=""
      className="fixed inset-x-0 bottom-0 z-[60] border-t border-line bg-white px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 shadow-[var(--shadow-overlay)] print:hidden lg:pb-4 lg:pt-4"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-8">
        <h2 id={`${id}-title`} className="sr-only">
          Cookies
        </h2>
        <p className="text-[14px] leading-snug text-slate lg:text-[15px]">
          Allow optional cookies to measure visits and ads?{' '}
          <button type="button" onClick={onChoose} className="font-medium underline underline-offset-2">
            Cookie settings
          </button>
          <span aria-hidden="true"> · </span>
          <Link href="/cookies" className="font-medium underline underline-offset-2">
            About cookies
          </Link>
        </p>
        <div className="grid shrink-0 grid-cols-2 gap-2 lg:w-[320px]">
          <button type="button" onClick={() => saveConsent(ESSENTIAL_ONLY)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Essential only
          </button>
          <button type="button" onClick={() => saveConsent(ACCEPT_ALL)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Accept all
          </button>
        </div>
      </div>
    </section>
  )
}

function Choice({ label, body, checked, onChange, disabled }: { label: string; body: string; checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3 rounded-[var(--radius-field)] border border-line p-3">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} aria-describedby={`${id}-body`} className="mt-1 size-5 shrink-0 accent-velvet" />
      <label htmlFor={id} className="flex flex-col gap-0.5">
        <span className="font-semibold">{label}</span>
        <span id={`${id}-body`} className="text-sm text-slate">
          {body}
        </span>
      </label>
    </div>
  )
}

/** Every choice, one at a time; reopened from "Cookie settings" in the footer. */
export function ConsentSettings({ open, onClose, current }: { open: boolean; onClose: () => void; current: Consent }) {
  // The sheet only renders its contents while open, so these start from the saved choice each time.
  const [marketing, setMarketing] = useState(current.marketing)
  const [analytics, setAnalytics] = useState(current.analytics)
  const save = (c: ConsentChoice) => {
    saveConsent(c)
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title="Cookie settings">
      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate">Essential</h3>
        <Choice label="Needed for the shop" body="Your basket, saved sofas and checkout. Always on." checked disabled />
        <h3 className="pt-2 text-sm font-semibold uppercase tracking-wide text-slate">Only if you allow them</h3>
        <Choice label="Google Analytics" body="Cookies that help us see which pages work, in Google Analytics." checked={analytics} onChange={setAnalytics} />
        <Choice
          label="Facebook and Instagram ads"
          body="Lets us link your visit and order to an ad and share conversion information with Meta to measure and improve our ads."
          checked={marketing}
          onChange={setMarketing}
        />
        <div className="flex flex-col gap-2 pt-2">
          <button type="button" onClick={() => save({ marketing, analytics })} className={buttonClasses({ variant: 'secondary' })}>
            Save my choices
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => save(ESSENTIAL_ONLY)} className={buttonClasses({ variant: 'secondary' })}>
              Essential only
            </button>
            <button type="button" onClick={() => save(ACCEPT_ALL)} className={buttonClasses({ variant: 'secondary' })}>
              Accept all
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  )
}

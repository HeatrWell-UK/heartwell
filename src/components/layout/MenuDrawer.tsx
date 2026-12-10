'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { lockScroll } from '@/lib/ui/scroll-lock'
import Link from 'next/link'
import Image from 'next/image'
import { ListIcon, MapPinIcon, XIcon } from '@phosphor-icons/react'
import { ABOUT_LINKS, BROWSE_LINKS, HELP_LINKS, type NavLink } from '@/config/navigation'
import type { NavSection } from '@/lib/catalogue/listing'
import { LogoLockup } from '@/components/brand/Logo'
import { WhatsAppButton } from '@/components/ui/WhatsAppButton'
import { WhatsAppGlyph } from '@/components/ui/WhatsAppGlyph'
import { CONTACT } from '@/config/contact'

/**
 * The main menu: a panel that slides in from the left over the page.
 *
 * The slide is a horizontal scroll-snap container (sheet + full-width spacer),
 * so a finger can drag it closed natively, with momentum, and it always
 * settles fully open or fully closed. An IntersectionObserver on the sheet is
 * the single source of truth for "open" and "closed", whatever closed it:
 * a swipe, a tap on the dim area, the close button, Escape or a link.
 *
 * It is a fixed overlay rather than a popover, so it works in every in-app
 * browser, including older iPhones. While open, the page behind is `inert`.
 *
 * Run 6 (Signature v2): two panes, as on Castlery. Departments and help on the
 * left (a vertical tab list: arrow keys move between them), the chosen pane on
 * the right, shapes as photo tiles; WhatsApp and the showroom stay pinned at
 * the bottom. Every link the old menu had is still in one of the panes.
 */
export function MenuDrawer({ shop }: { shop: NavSection[] }) {
  const [mounted, setMounted] = useState(false)
  const [pane, setPane] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLElement>(null)
  const closeRequested = useRef(false)

  const close = useCallback(() => {
    closeRequested.current = true
    const scroller = scrollerRef.current
    if (!scroller) return
    const closedAt = scroller.scrollWidth - scroller.clientWidth
    // Already at the closed position (closed before it finished opening): no
    // scroll will happen for the observer to see, so unmount directly.
    if (scroller.scrollLeft >= closedAt - 1) setMounted(false)
    else scroller.scrollTo({ left: closedAt, behavior: 'smooth' })
  }, [])

  // Once mounted: start off-screen, then slide in.
  useEffect(() => {
    if (!mounted) return
    const scroller = scrollerRef.current
    const sheet = sheetRef.current
    const overlay = overlayRef.current
    if (!scroller || !sheet || !overlay) return

    scroller.scrollTo({ left: scroller.scrollWidth, behavior: 'instant' as ScrollBehavior })
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => scroller.scrollTo({ left: 0, behavior: 'smooth' })),
    )

    const setDim = () => {
      const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / sheet.offsetWidth))
      overlay.style.setProperty('--dim', String(ratio))
    }
    scroller.addEventListener('scroll', setDim, { passive: true })
    setDim()

    const page = document.getElementById('page')
    const threshold = 1 / window.innerWidth
    // The sheet starts off-screen, so "not visible" only means closed once it
    // has been fully open at least once.
    let hasOpened = false
    let release: (() => void) | null = null
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1)
        if (!entry) return
        if (entry.intersectionRatio === 1) {
          hasOpened = true
          if (page) page.inert = true
          if (!release) release = lockScroll()
          triggerRef.current?.setAttribute('aria-expanded', 'true')
          sheet.focus({ preventScroll: true })
        } else if ((hasOpened || closeRequested.current) && entry.intersectionRatio < threshold) {
          if (page) page.inert = false
          release?.()
          release = null
          triggerRef.current?.setAttribute('aria-expanded', 'false')
          setMounted(false)
          triggerRef.current?.focus({ preventScroll: true })
        }
      },
      { root: overlay, threshold: [threshold, 1] },
    )
    observer.observe(sheet)

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)

    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', setDim)
      observer.disconnect()
      document.removeEventListener('keydown', onKey)
      if (page) page.inert = false
      release?.()
    }
  }, [mounted, close])

  const season = BROWSE_LINKS.filter((l) => l.href === '/christmas' || l.href === '/new-year' || l.href === '/sale')
  const browse = BROWSE_LINKS.filter((l) => !season.includes(l))
  const panes: { title: string; tiles?: NavSection['links']; links: NavLink[] }[] = [
    ...shop.map((s, i) => ({
      title: i === 0 ? s.title.replace(/^Shop /, '').replace(/^\w/, (c) => c.toUpperCase()) : s.title,
      tiles: s.links.filter((l) => l.image),
      links: s.links.filter((l) => !l.image),
    })),
    { title: 'Christmas event', links: season },
    { title: 'Ranges and fabrics', links: [...browse, { label: 'Fabric samples', href: '/fabric-samples' }] },
    { title: 'Help', links: HELP_LINKS.filter((l) => l.href !== '/fabric-samples') },
    { title: 'Heartwell', links: ABOUT_LINKS },
  ]
  const current = panes[Math.min(pane, panes.length - 1)]!
  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? panes.length - 1 : null
    if (next === null) return
    e.preventDefault()
    const n = (next + panes.length) % panes.length
    setPane(n)
    document.getElementById(`menu-tab-${n}`)?.focus()
  }
  const iconButton = 'flex size-11 items-center justify-center rounded-full text-ink hover:bg-stone'

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Open menu"
        aria-expanded="false"
        aria-controls="main-menu"
        onClick={() => {
          closeRequested.current = false
          setMounted(true)
        }}
        className={iconButton}
      >
        <ListIcon aria-hidden="true" size={24} />
      </button>

      {mounted &&
        createPortal(
          <div
            ref={overlayRef}
            className="fixed inset-0 z-50"
            style={{ ['--dim' as string]: 0 }}
            onClick={(e) => {
              if (!sheetRef.current?.contains(e.target as Node)) close()
            }}
          >
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-wine-deep" style={{ opacity: 'calc(var(--dim) * 0.6)' }} />
            <div
              ref={scrollerRef}
              className="no-scrollbar relative grid h-full snap-x snap-mandatory overflow-x-scroll overscroll-none [grid-template-columns:min(30rem,94vw)_100%]"
            >
              <nav ref={sheetRef} id="main-menu" aria-label="Main menu" tabIndex={-1} className="flex h-svh snap-start flex-col bg-white shadow-overlay outline-none">
                <div className="flex items-center justify-between gap-2 border-b border-line-soft px-2 py-1.5">
                  <LogoLockup height={26} />
                  <button type="button" aria-label="Close menu" onClick={close} className={iconButton}>
                    <XIcon aria-hidden="true" size={24} />
                  </button>
                </div>
                <form action="/search" role="search" className="flex gap-2 border-b border-line-soft px-3 py-2.5">
                  <label htmlFor="menu-search" className="sr-only">
                    Search sofas
                  </label>
                  <input
                    id="menu-search"
                    name="q"
                    type="search"
                    enterKeyHint="search"
                    placeholder="Search sofas"
                    className="h-11 min-w-0 flex-1 rounded-[var(--radius-field)] border-[1.5px] border-field bg-white px-3.5 text-ink placeholder:text-slate focus:border-velvet focus:outline-none"
                  />
                </form>
                <div className="grid min-h-0 flex-1 grid-cols-[38%_1fr]">
                  <div role="tablist" aria-orientation="vertical" aria-label="Menu sections" className="flex flex-col overflow-y-auto border-r border-line-soft bg-stone py-1">
                    {panes.map((p, i) => (
                      <button
                        key={p.title}
                        id={`menu-tab-${i}`}
                        type="button"
                        role="tab"
                        aria-selected={i === pane}
                        aria-controls="menu-pane"
                        tabIndex={i === pane ? 0 : -1}
                        onClick={() => setPane(i)}
                        onKeyDown={(e) => onTabKey(e, i)}
                        className={`relative flex min-h-12 items-center px-3 text-left text-[15px] leading-tight ${
                          i === pane ? 'bg-white font-semibold text-velvet before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-velvet' : 'text-slate hover:text-ink'
                        }`}
                      >
                        {p.title}
                      </button>
                    ))}
                  </div>
                  <div id="menu-pane" role="tabpanel" aria-labelledby={`menu-tab-${pane}`} className="overflow-y-auto px-3 pb-4 pt-3">
                    {current.tiles && current.tiles.length > 0 && (
                      <ul className="grid grid-cols-2 gap-x-2.5 gap-y-3">
                        {current.tiles.map((l) => (
                          <li key={l.href}>
                            <Link href={l.href} onClick={close} className="group flex flex-col gap-1.5 text-[14px] font-semibold leading-tight text-ink no-underline hover:text-velvet">
                              <span className="hw-niche hw-niche-square bg-stone">
                                <Image src={l.image!} alt="" fill sizes="140px" className="object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                              </span>
                              {l.label}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    {current.links.length > 0 && (
                      <ul className={`flex flex-col ${current.tiles?.length ? 'mt-3 border-t border-line-soft pt-2' : ''}`}>
                        {current.links.map((l) => (
                          <li key={l.href}>
                            <Link href={l.href} onClick={close} className="flex min-h-11 items-center text-[15px] text-ink no-underline hover:text-velvet">
                              {l.label}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-line-soft bg-gold-cream-tint px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
                  <WhatsAppButton
                    message="Hello Heartwell, I have a question about your sofas."
                    context="menu"
                    className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-velvet-sheen px-3 text-[15px] font-semibold text-white no-underline hover:text-white hover:brightness-110"
                  >
                    <span className="flex size-6 items-center justify-center rounded-full bg-white">
                      <WhatsAppGlyph size={16} />
                    </span>
                    WhatsApp us
                  </WhatsAppButton>
                  <Link
                    href={CONTACT.visitAddress ? '/visit-us' : '/contact'}
                    onClick={close}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-full border-[1.5px] border-velvet bg-white px-3 text-[15px] font-semibold text-velvet no-underline hover:bg-gold-cream-tint hover:text-velvet"
                  >
                    <MapPinIcon aria-hidden="true" size={18} />
                    {CONTACT.visitAddress ? 'Showroom' : 'Contact us'}
                  </Link>
                </div>
              </nav>
              <div aria-hidden="true" className="snap-end" />
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

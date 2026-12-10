// @vitest-environment node
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'

const src = (p: string) => readFileSync(p, 'utf8')

describe('Run 19D: the home page never widens the phone layout', () => {
  it('the hidden "Previously" label is positioned inside the struck price', () => {
    expect(src('src/components/ui/SeasonPrice.tsx')).toMatch(/<s className="relative [^"]*">\s*<span className="sr-only">Previously <\/span>/)
  })
  it('range cards and the home ranges rail contain their positioned children', () => {
    expect(src('src/components/catalogue/RangeCard.tsx')).toMatch(/className="group @container relative flex h-full flex-col overflow-hidden/)
    expect(src('src/components/home/OurRanges.tsx')).toMatch(/<ul className="hw-rail no-scrollbar relative flex[^"]*overflow-x-auto/)
  })
})

describe('Run 19D: the offer sheet opens only on request', () => {
  const sheet = src('src/components/season/OfferSheet.tsx')
  it('has no timer and no automatic open', () => {
    // The only timer left resets the "Copied" label; none opens the sheet.
    expect(sheet.match(/setTimeout\(/g)?.length ?? 0).toBe(1)
    expect(sheet).toMatch(/setTimeout\(\(\) => setCopied\(false\)/)
    expect(sheet).not.toMatch(/DELAY_MS/)
    expect(sheet).toMatch(/window\.addEventListener\(OFFER_SHEET_EVENT, open\)/)
  })
  it('product panel and home hero offer a Details button', () => {
    expect(src('src/components/offer/EventOffer.tsx')).toMatch(/onClick=\{openOfferSheet\}[\s\S]{0,400}Details/)
    expect(src('src/components/home/HeroOffer.tsx')).toMatch(/onClick=\{openOfferSheet\}[\s\S]{0,300}Offer details/)
  })
  it('openOfferSheet dispatches the event', async () => {
    const seen: string[] = []
    ;(globalThis as unknown as { window: EventTarget }).window = new EventTarget()
    const { openOfferSheet, OFFER_SHEET_EVENT } = await import('@/lib/offers/offer-sheet-event')
    window.addEventListener(OFFER_SHEET_EVENT, (e) => seen.push(e.type))
    openOfferSheet()
    expect(seen).toEqual(['hw:offer-open'])
  })
})

describe('Run 19D: one shared scroll lock', () => {
  afterEach(() => {
    delete (globalThis as { document?: unknown }).document
  })
  it('restores the page only when the last overlay closes, in any order', async () => {
    const style = { overflow: '' }
    ;(globalThis as unknown as { document: unknown }).document = { documentElement: { style } }
    const { lockScroll, scrollLockHolders } = await import('@/lib/ui/scroll-lock')
    const a = lockScroll()
    const b = lockScroll()
    expect(style.overflow).toBe('hidden')
    a()
    a() // double release is harmless
    expect(style.overflow).toBe('hidden')
    b()
    expect(style.overflow).toBe('')
    expect(scrollLockHolders()).toBe(0)
  })
  it('the cookie card and the menu use it, and nothing else writes the page overflow', () => {
    expect(src('src/components/tracking/ConsentBanner.tsx')).toMatch(/const release = lockScroll\(\)/)
    expect(src('src/components/layout/MenuDrawer.tsx')).toMatch(/release = lockScroll\(\)/)
    expect(src('src/components/tracking/ConsentBanner.tsx')).not.toMatch(/style\.overflow =/)
    expect(src('src/components/layout/MenuDrawer.tsx')).not.toMatch(/style\.overflow =/)
  })
  it('Escape answers the cookie card only when it is the overlay in front', () => {
    expect(src('src/components/tracking/ConsentBanner.tsx')).toMatch(/if \(document\.querySelector\('dialog\[open\]'\)\) return/)
  })
})

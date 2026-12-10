import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OFFER_SHEET_DELAY_MS, otherOverlayOpen } from '@/components/season/OfferSheet'

// Run 19C owner report: the £50 sheet opened over the cookie question on first load.
type Fake = { visible: boolean; contains?: (e: unknown) => boolean }
const el = (visible: boolean): Fake & { getClientRects: () => unknown[] } => ({ visible, getClientRects: () => (visible ? [{}] : []) })
const doc = (els: unknown[]) => ({ querySelectorAll: () => els }) as unknown as Document
const own = { contains: () => false } as unknown as Element

describe('offer sheet waits its turn', () => {
  it('waits 20 seconds', () => expect(OFFER_SHEET_DELAY_MS).toBe(20_000))
  it('sees the cookie question or another open overlay', () => {
    expect(otherOverlayOpen(own, doc([el(true)]))).toBe(true)
  })
  it('ignores hidden overlays and itself', () => {
    expect(otherOverlayOpen(own, doc([el(false)]))).toBe(false)
    expect(otherOverlayOpen(own, doc([own]))).toBe(false)
    expect(otherOverlayOpen(own, doc([]))).toBe(false)
  })
  it('only starts its timer once the cookie question is answered', () => {
    const src = readFileSync('src/components/season/OfferSheet.tsx', 'utf8')
    expect(src).toMatch(/if \(!due \|\| quiet \|\| !answered\) return/)
    expect(src).toMatch(/parseConsent\(rawConsent \|\| null\)\.at !== null/)
  })
})

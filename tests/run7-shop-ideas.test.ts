import { describe, expect, it } from 'vitest'
import { addViewed, MAX_VIEWED, parseViewed, pickUpRow } from '@/lib/basket/viewed-model'
import { smartStickyTop } from '@/lib/ui/smart-sticky'
import { easeOut, rollingFigure } from '@/components/checkout/RollingPrice'

const p = (slug: string) => ({ slug })
const slugs = (items: { slug: string }[]) => items.map((i) => i.slug)

describe('recently viewed trail', () => {
  it('keeps clean slugs only, newest first, up to the limit', () => {
    expect(parseViewed(['ashton', 'Bad Slug', 3, 'sims-footstool', null])).toEqual(['ashton', 'sims-footstool'])
    expect(parseViewed('ashton')).toEqual([])
    expect(parseViewed(Array.from({ length: 20 }, (_, i) => `p${i}`))).toHaveLength(MAX_VIEWED)
  })

  it('moves a piece seen again to the front without duplicating it', () => {
    expect(addViewed(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b'])
    expect(addViewed(Array.from({ length: MAX_VIEWED }, (_, i) => `p${i}`), 'new')[0]).toBe('new')
    expect(addViewed(Array.from({ length: MAX_VIEWED }, (_, i) => `p${i}`), 'new')).toHaveLength(MAX_VIEWED)
  })
})

describe('Pick up where you left off', () => {
  const others = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'].map(p)

  it('shows nothing for a first visit', () => {
    expect(pickUpRow([], others)).toEqual({ items: [], toppedUp: false })
  })

  it('tops one piece up to a whole row of four, skipping pieces already seen', () => {
    const row = pickUpRow([p('f2')], others)
    expect(slugs(row.items)).toEqual(['f2', 'f1', 'f3', 'f4'])
    expect(row.toppedUp).toBe(true)
  })

  it('four seen fill a row on their own', () => {
    const row = pickUpRow(['a', 'b', 'c', 'd'].map(p), others)
    expect(slugs(row.items)).toEqual(['a', 'b', 'c', 'd'])
    expect(row.toppedUp).toBe(false)
  })

  it('five to eight seen make a row of eight, topped up', () => {
    const row = pickUpRow(['a', 'b', 'c', 'd', 'e'].map(p), others)
    expect(row.items).toHaveLength(8)
    expect(slugs(row.items).slice(0, 5)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(row.toppedUp).toBe(true)
  })

  it('falls back to a whole row of four when eight cannot be filled', () => {
    const row = pickUpRow(['a', 'b', 'c', 'd', 'e', 'g'].map(p), [p('f1')])
    expect(slugs(row.items)).toEqual(['a', 'b', 'c', 'd'])
    expect(row.toppedUp).toBe(false)
  })
})

describe('smart sticky column', () => {
  it('pins under the bar when the column fits the window', () => {
    expect(smartStickyTop(42, 900, 707)).toBe(58)
  })

  it('holds a column taller than the window with its foot in view', () => {
    expect(smartStickyTop(42, 640, 707)).toBe(-83)
    expect(smartStickyTop(0, 900, 1421)).toBe(-537)
  })
})

describe('rolling total', () => {
  it('eases out from the list price to the price paid and lands exactly', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeOut(0.5)).toBeGreaterThan(0.5)
    expect(rollingFigure(799, 749, 0)).toBe(799)
    const mid = rollingFigure(799, 749, 450)
    expect(mid).toBeLessThan(799)
    expect(mid).toBeGreaterThan(749)
    expect(rollingFigure(799, 749.5, 900)).toBe(749.5)
    expect(rollingFigure(799, 749, 5000)).toBe(749)
  })
})

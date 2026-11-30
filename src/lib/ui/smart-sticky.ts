'use client'

import { useEffect, type RefObject } from 'react'

const GAP = 16
const DESKTOP = '(min-width: 1024px)'

/**
 * Where a pinned column stops (Run 7): just under
 * the bar pinned at the top when the column fits the window; when it's taller
 * than the window, it scrolls with the page until its bottom is in view and
 * holds there, so nothing at its foot is ever out of reach.
 */
export function smartStickyTop(barBottom: number, viewport: number, height: number, gap = GAP): number {
  return Math.round(Math.min(barBottom + gap, viewport - height - gap))
}

/**
 * Keeps a `lg:sticky` column's `top` right on desktops (the element supplies
 * position: sticky itself). Measured on resize, when the column or the season
 * bar (--hw-bar-h) changes size, and again a moment after scrolling stops.
 */
export function useSmartSticky(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const desktop = window.matchMedia(DESKTOP)
    let frame = 0
    let settle = 0

    const measure = () => {
      frame = 0
      if (!desktop.matches) {
        el.style.removeProperty('top')
        return
      }
      const bar = parseFloat(getComputedStyle(root).getPropertyValue('--hw-bar-h')) || 0
      el.style.top = `${smartStickyTop(bar, window.innerHeight, el.offsetHeight)}px`
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const onScroll = () => {
      window.clearTimeout(settle)
      settle = window.setTimeout(schedule, 360)
    }

    measure()
    const resized = new ResizeObserver(schedule)
    resized.observe(el)
    const barChanged = new MutationObserver(schedule)
    barChanged.observe(root, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', onScroll, { passive: true })
    desktop.addEventListener('change', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settle)
      resized.disconnect()
      barChanged.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', onScroll)
      desktop.removeEventListener('change', schedule)
      el.style.removeProperty('top')
    }
  }, [ref])
}

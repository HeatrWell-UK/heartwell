'use client'

import { useEffect, useState } from 'react'
import { formatPrice } from '@/lib/format'
import { useReducedMotion } from '@/components/season/browserPrefs'

const DURATION = 900

/** Ease-out (cubic): quick at first, settling gently on the figure paid. */
export function easeOut(t: number): number {
  return 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3)
}

/** The figure shown `elapsed` ms into the roll from `from` down to `to`, in whole pounds until it lands. */
export function rollingFigure(from: number, to: number, elapsed: number, duration = DURATION): number {
  if (elapsed >= duration) return to
  return Math.round(from - (from - to) * easeOut(elapsed / duration))
}

/**
 * Run 7: the total rolls down once, from the list price to
 * what's paid, the first time an offer comes off on this page (about 0.9 s);
 * every later change just shows. Instant with reduced motion. Screen readers
 * get only the final figure.
 */
export function RollingPrice({ value, from }: { value: number; from: number }) {
  const reduced = useReducedMotion()
  const [done, setDone] = useState(false)
  const [figure, setFigure] = useState<number | null>(null)
  const rolling = !done && !reduced && from > value

  useEffect(() => {
    if (!rolling) return
    let frame = 0
    const start = performance.now()
    const step = (now: number) => {
      const next = rollingFigure(from, value, now - start)
      if (next === value) {
        setDone(true)
        setFigure(null)
        return
      }
      setFigure(next)
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [rolling, from, value])

  const shown = rolling ? (figure ?? from) : value
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {formatPrice(shown)}
      </span>
      <span className="sr-only">{formatPrice(value)}</span>
    </>
  )
}

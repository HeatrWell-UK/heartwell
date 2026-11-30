// Run 7: the pieces this device has looked at, newest first, for the home page's
// "Pick up where you left off". Product slugs only, kept in localStorage: never sent anywhere but the
// read-only card lookup, never tracked.

export const MAX_VIEWED = 12

export function parseViewed(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((s): s is string => typeof s === 'string' && s.length <= 200 && /^[a-z0-9-]+$/.test(s)).slice(0, MAX_VIEWED)
}

/** The slug moves to the front; the oldest drop off past the limit. */
export function addViewed(list: string[], slug: string): string[] {
  return [slug, ...list.filter((s) => s !== slug)].slice(0, MAX_VIEWED)
}

/**
 * Whole rows only (4 or 8 cards): the pieces looked at, in order, then topped up
 * with pieces not seen yet. `toppedUp` says whether any were added.
 */
export function pickUpRow<T extends { slug: string }>(viewed: T[], others: T[]): { items: T[]; toppedUp: boolean } {
  const seen = viewed.slice(0, 8)
  if (seen.length === 0) return { items: [], toppedUp: false }
  const size = seen.length > 4 ? 8 : 4
  const skip = new Set(seen.map((p) => p.slug))
  const extra = others.filter((p) => !skip.has(p.slug)).slice(0, size - seen.length)
  const items = [...seen, ...extra]
  // Not enough to fill a row of eight: a full row of four instead.
  const whole = items.length >= size ? items : items.slice(0, 4)
  return { items: whole.length === 4 || whole.length === 8 ? whole : [], toppedUp: whole.length > seen.length }
}

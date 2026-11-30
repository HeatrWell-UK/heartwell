'use server'

import { z } from 'zod'
import { getListing } from '@/lib/catalogue/listing'
import { pickFeatured } from '@/components/home/FeaturedSofas'
import { MAX_VIEWED, pickUpRow } from '@/lib/basket/viewed-model'
import type { ListingProduct } from '@/lib/catalogue/listing-types'

const Slugs = z.array(z.string().max(200).regex(/^[a-z0-9-]+$/)).max(MAX_VIEWED)

/**
 * Cards for the home page's "Pick up where you left off" (Run 7): the pieces this
 * device looked at that are still on sale, topped up to a whole row with the
 * owner's featured pieces it hasn't seen, ones not in the next row first. Read-only, from the cached listing.
 */
export async function loadPickUp(input: unknown): Promise<{ ok: true; items: ListingProduct[]; toppedUp: boolean } | { ok: false }> {
  const parsed = Slugs.safeParse(input)
  if (!parsed.success) return { ok: false }
  const listing = await getListing()
  const bySlug = new Map(listing.map((p) => [p.slug, p]))
  const viewed = parsed.data.map((s) => bySlug.get(s)).filter((p): p is ListingProduct => Boolean(p))
  // Top-ups prefer featured pieces that aren't already in "Sofas to start with" just below (its first eight).
  const featured = pickFeatured(listing, 24)
  const row = pickUpRow(viewed, [...featured.slice(8), ...featured.slice(0, 8)])
  // The tiles need none of the range's introduction.
  return { ok: true, items: row.items.map((p) => ({ ...p, rangeDescription: null })), toppedUp: row.toppedUp }
}

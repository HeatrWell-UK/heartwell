'use client'

import { useEffect, useState } from 'react'
import { FeaturedSofas } from '@/components/home/FeaturedSofas'
import { useViewed } from '@/lib/basket/viewed'
import { loadPickUp } from '@/lib/home/viewed-actions'
import type { ListingProduct } from '@/lib/catalogue/listing-types'

/**
 * Run 7: a returning visitor's own sofas first, as whole
 * rows (four or eight), topped up with featured pieces they haven't seen, and
 * the heading says so. Nothing shows for a first visit. Read from this device only.
 */
export function PickUpRow({ fabricCount, total }: { fabricCount: number; total: number }) {
  const viewed = useViewed()
  const key = viewed.join('|')
  const [row, setRow] = useState<{ items: ListingProduct[]; toppedUp: boolean } | null>(null)

  useEffect(() => {
    if (viewed.length === 0) return
    let live = true
    loadPickUp(viewed)
      .then((res) => {
        if (live && res.ok) setRow({ items: res.items, toppedUp: res.toppedUp })
      })
      .catch(() => {
        // Offline or busy: the row simply doesn't show.
      })
    return () => {
      live = false
    }
    // Reload only when the trail itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (viewed.length === 0 || !row || row.items.length === 0) return null
  return (
    <FeaturedSofas
      id="pick-up"
      title={row.toppedUp ? 'Where you left off, plus a few more' : 'Pick up where you left off'}
      products={row.items}
      fabricCount={fabricCount}
      total={total}
    />
  )
}

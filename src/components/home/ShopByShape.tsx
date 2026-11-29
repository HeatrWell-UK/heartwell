import Image from 'next/image'
import Link from 'next/link'
import { WhenNear } from '@/components/ui/WhenNear'
import { PayAmount } from '@/components/ui/SeasonPrice'
import { LogoStacked } from '@/components/brand/Logo'
import { hasShapePlan } from '@/components/catalogue/ShapePlan'
import { sentenceCase } from '@/lib/catalogue/listing'
import type { ListingProduct } from '@/lib/catalogue/listing-types'
import { categoryHref, subtreeIds, type CategoryNode } from '@/lib/catalogue/tree'

const listFormat = new Intl.ListFormat('en-GB', { type: 'conjunction' })

/**
 * The shape categories in the tree's order, each with the owner's photo in an
 * arch like the hero's alcoves and its top-view plan, then a velvet arch for
 * everything. Fabric and leather aren't shapes, so they're named on that tile
 * instead. Photos settle in their arches as they scroll in (.hw-settle).
 */
export function ShopByShape({ tree, department, listing }: { tree: CategoryNode[]; department: CategoryNode; listing: ListingProduct[] }) {
  const shapes = tree.filter((c) => c.parentId === department.id && hasShapePlan(c.slug)).sort((a, b) => a.sort - b.sort)
  if (shapes.length === 0) return null
  const countIn = (c: CategoryNode) => {
    const ids = subtreeIds(tree, c.id)
    return listing.filter((p) => p.categoryIds.some((id) => ids.has(id))).length
  }
  // The lowest list price in each shape (the season price follows in the browser, PayAmount).
  const from = (c: CategoryNode) => {
    const ids = subtreeIds(tree, c.id)
    const prices = listing.filter((p) => p.categoryIds.some((id) => ids.has(id)) && !p.offerExcluded).map((p) => p.price)
    return prices.length ? Math.min(...prices) : null
  }
  const others = tree.filter((c) => c.parentId === department.id && !hasShapePlan(c.slug)).sort((a, b) => a.sort - b.sort)

  return (
    <section aria-labelledby="by-shape" className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-12 lg:gap-8 lg:px-6 lg:pt-20">
      <h2 id="by-shape" className="text-[30px] leading-tight lg:text-[42px]">
        Shop by shape
      </h2>
      <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-6 lg:gap-x-5">
        {shapes.map((c) => {
          const n = countIn(c)
          return (
            <li key={c.id} className="w-[60%] shrink-0 snap-start sm:w-auto">
              <Link
                href={categoryHref(tree, c)}
                className="group flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-white text-ink no-underline ring-1 ring-line-soft transition-[box-shadow,translate] duration-300 hover:-translate-y-0.5 hover:text-ink hover:shadow-[0_14px_30px_-18px_rgb(58_10_18/0.45)]"
              >
                <span className="block bg-gold-cream-tint px-2 pt-2">
                <span className="hw-niche hw-settle bg-stone">
                  {c.imageUrl && (
                    <WhenNear className="absolute inset-0">
                      <Image
                        src={c.imageUrl}
                        alt=""
                        fill
                        sizes="(min-width: 1200px) 180px, (min-width: 1024px) 15vw, (min-width: 640px) 31vw, 47vw"
                        className="object-cover"
                      />
                    </WhenNear>
                  )}
                </span>
                </span>
                <span className="flex items-center gap-2.5 px-3 pb-3 pt-2.5">
                  
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[16px] font-semibold leading-snug group-hover:text-velvet">{sentenceCase(c.name)}</span>
                    {n > 0 && (
                      <span className="text-[13px] leading-snug text-slate">
                        {n} to choose
                        {from(c) !== null && (
                          <>
                            , from <span className="font-semibold text-ink"><PayAmount list={from(c)!} /></span>
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
        <li className="w-[60%] shrink-0 snap-start sm:w-auto">
          <Link
            href={categoryHref(tree, department)}
            className="hw-niche hw-velvet flex h-full !aspect-auto min-h-[260px] flex-col items-center justify-between gap-3 p-5 text-center text-white no-underline hover:text-white lg:p-6"
          >
            {/* Run 6 (owner): the Heartwell mark, so the tile reads as ours, not a plain red panel. */}
            <LogoStacked reversed width={120} className="mt-3 h-auto w-[62%] max-w-[140px] drop-shadow-[0_6px_14px_rgb(20_2_6/0.45)]" />
            <span className="flex flex-col items-center gap-2">
            <span className="text-gold-lit font-display text-[26px] leading-[1.1] lg:text-[28px]">
              All {countIn(department)} {department.name.toLowerCase()}
            </span>
            {others.length > 0 && (
              <span className="text-[14px] leading-snug text-on-wine">
                Including {listFormat.format(others.map((c) => c.name.toLowerCase()))}
              </span>
            )}
            <span className="mt-1 inline-flex min-h-11 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-velvet">Shop all</span>
            </span>
          </Link>
        </li>
      </ul>
    </section>
  )
}

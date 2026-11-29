import Link from 'next/link'
import { ProductTile } from '@/components/catalogue/ProductTile'
import type { ListingProduct } from '@/lib/catalogue/listing-types'

/**
 * Run 6 (owner: "get the customer to click"): real pieces right after the
 * shapes, as the same cards the collection pages use (photo, what you pay,
 * size and colour, swatches). The owner's featured pieces first (catalogue
 * flag), one per range so it isn't eight of the same sofa, photographed only.
 * A row to swipe on phones, a grid of four on desktops. No sales claims.
 */
export function pickFeatured(listing: ListingProduct[], count = 8): ListingProduct[] {
  const seen = new Set<string>()
  return [...listing]
    .filter((p) => p.image && !p.offerExcluded)
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.rangeSort - b.rangeSort || a.sort - b.sort)
    .filter((p) => {
      const key = p.rangeSlug ?? p.slug
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, count)
}

export function FeaturedSofas({
  products,
  fabricCount,
  total,
  title = 'Sofas to start with',
  id = 'featured',
  className = 'pt-12 lg:pt-20',
}: {
  products: ListingProduct[]
  fabricCount: number
  total: number
  title?: string
  id?: string
  className?: string
}) {
  if (products.length === 0) return null
  return (
    <section aria-labelledby={id} className={`mx-auto flex w-full max-w-[1200px] flex-col gap-5 lg:gap-7 lg:px-6 ${className}`}>
      <div className="flex items-end justify-between gap-4 px-4 lg:px-0">
        <h2 id={id} className="text-[30px] leading-tight lg:text-[42px]">
          {title}
        </h2>
        <Link href="/sofas" className="shrink-0 pb-1 text-[15px] font-semibold lg:text-[16px]">
          See all {total}
        </Link>
      </div>
      <ul className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 lg:grid lg:grid-cols-4 lg:gap-6 lg:overflow-visible lg:px-0">
        {products.map((p) => (
          <li key={p.slug} className="w-[62%] shrink-0 snap-start sm:w-[40%] lg:w-auto">
            <ProductTile product={p} defer fabricCount={fabricCount} />
          </li>
        ))}
      </ul>
    </section>
  )
}

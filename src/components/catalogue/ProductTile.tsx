import Image from 'next/image'
import Link from 'next/link'
import { ImageIcon } from '@phosphor-icons/react/ssr'
import { Price } from '@/components/ui/Price'
import { SeasonPrice } from '@/components/ui/SeasonPrice'
import { WhenNear } from '@/components/ui/WhenNear'
import { SaveButton } from '@/components/product/SaveButton'
import type { ListingProduct } from '@/lib/catalogue/listing-types'
import { sizeLabel } from '@/lib/catalogue/range-sizes'
import { dealFor, dealLabel } from '@/lib/catalogue/deal'
import { formatPrice } from '@/lib/format'
import { cn } from '@/lib/cn'

/** "5 seater corner, high back", "Armed U-shape". */
export function sizeLine(p: Pick<ListingProduct, 'axis1Value' | 'axis2Value'>): string | null {
  const parts = [p.axis1Value, p.axis2Value].filter((v): v is string => Boolean(v)).map(sizeLabel)
  if (parts.length === 0) return null
  return parts.map((part, i) => (i === 0 ? part : part.charAt(0).toLowerCase() + part.slice(1))).join(', ')
}

/**
 * A label only where it tells pieces apart (audit A3): nearly everything is
 * made to order, so that says nothing on a tile (the product page says it).
 * Ready-made labels describe how the piece is supplied.
 */
function badgeFor(p: ListingProduct): string | null {
  if (p.reclining === 'Electric') return 'Electric recliner'
  if (p.reclining) return 'Reclining'
  if (!p.madeToOrder) return 'Ready made'
  return null
}

/**
 * A product in a grid (Run 6 recovery, after Loaf's product cards, in
 * Heartwell's own look): the owner's photo in its arch, the save heart on its
 * shoulder, then a card that answers what a shopper scans for: the range, the
 * size and the colour shown, what THEY pay (SeasonPrice: the season's price
 * when their window is live, the list price struck through only where it was
 * a genuine earlier price), and the real colours with how many there are.
 * How it's supplied (electric recliner, ready made) sits in the card, not on
 * the photo. `eager` for the first row; photos further down wait until near.
 */
export function ProductTile({ product: p, eager = false, defer = false, fabricCount }: { product: ListingProduct; eager?: boolean; defer?: boolean; fabricCount?: number }) {
  const deal = dealFor(p.price, p.wasPrice)
  const badge = deal ? dealLabel(deal, formatPrice) : badgeFor(p)
  const size = sizeLine(p)
  // "Ashton" over "3+2 seater, high back" rather than "Ashton 3+2 Seater High Back" over the same words again.
  const name = p.rangeName && size ? p.rangeName : p.title
  const lead = p.colours[0]?.name ?? null
  const choice =
    p.madeToOrder && fabricCount
      ? `${fabricCount} fabrics`
      : p.colours.length > 1
        ? `${p.colours.length} colours`
        : null
  const image = p.image && (
    <Image
      src={p.image}
      alt={p.imageAlt}
      fill
      loading={eager ? 'eager' : undefined}
      fetchPriority={eager ? 'high' : undefined}
      sizes="(min-width: 1200px) 290px, (min-width: 1024px) 23vw, (min-width: 640px) 31vw, 47vw"
      className="object-cover"
    />
  )
  return (
    <div className="hw-card group/card relative flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-white ring-1 ring-line-soft transition-[box-shadow,translate] duration-300 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-18px_rgb(58_10_18/0.45)]">
      <Link href={`/products/${p.slug}`} className="group flex flex-1 flex-col text-ink no-underline hover:text-ink">
        <span className="block bg-gold-cream-tint px-2.5 pt-2.5 sm:px-3 sm:pt-3">
          <span className="hw-niche hw-niche-square bg-stone">
            {image ? (
              defer ? (
                <WhenNear className="absolute inset-0">{image}</WhenNear>
              ) : (
                image
              )
            ) : (
              <span className="flex h-full flex-col items-center justify-center gap-1 text-[13px] text-slate">
                <ImageIcon aria-hidden="true" size={28} />
                Photo coming soon
              </span>
            )}
          </span>
        </span>
        <span className="flex flex-1 flex-col gap-1 px-3 pb-3 pt-2.5 sm:px-4 sm:pb-4 sm:pt-3">
          <span className="font-display text-[19px] leading-[1.15] group-hover:text-velvet sm:text-[21px]">{name}</span>
          <span className="text-[13px] leading-snug text-slate sm:text-[14px]">
            {[size, lead].filter(Boolean).join(' in ')}
          </span>
          {badge && <span className={cn('text-[12px] font-semibold leading-snug sm:text-[13px]', deal ? 'text-velvet' : 'text-gold-dark')}>{badge}</span>}
          <span className="mt-auto pt-2">
            {deal ? (
              <span className="flex items-baseline gap-1.5">
                <Price amount={p.price} className="text-[19px]" />
                <s className="font-display text-[15px] text-slate">
                  <span className="sr-only">, was </span>
                  {formatPrice(deal.was)}
                </s>
              </span>
            ) : (
              <SeasonPrice list={p.price} referenceOk={p.referenceOk} excluded={p.offerExcluded} from={p.colours.length > 1} stack />
            )}
          </span>
        </span>
      </Link>
      {(p.colours.length > 0 || choice) && (
        <div className="flex items-center gap-2 border-t border-line-soft px-3 py-2 sm:px-4">
          {p.colours.length > 0 && (
            <span className="flex items-center gap-1" aria-label={`Colours: ${p.colours.map((c) => c.name).join(', ')}`} role="img">
              {p.colours.slice(0, 5).map((c, i) => (
                <span key={`${c.name}-${i}`} className="size-4 rounded-[4px] ring-1 ring-black/15" style={{ backgroundColor: c.hex ?? '#F5F1EF' }} />
              ))}
            </span>
          )}
          {choice && <span className="min-w-0 truncate text-[12px] text-slate sm:text-[13px]">{choice}</span>}
        </div>
      )}
      {/* On the arch's shoulder. */}
      <SaveButton slug={p.slug} sku={null} noun={p.typeName.toLowerCase()} name={p.title} className="right-1.5 top-1.5 size-11 ring-1 ring-line" iconSize={18} />
    </div>
  )
}

export function ProductGrid({ products, eagerCount = 2, fabricCount }: { products: ListingProduct[]; eagerCount?: number; fabricCount?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-x-2.5 gap-y-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-6">
      {products.map((p, i) => (
        <li key={p.slug}>
          <ProductTile product={p} eager={i < eagerCount} defer={i >= 6} fabricCount={fabricCount} />
        </li>
      ))}
    </ul>
  )
}

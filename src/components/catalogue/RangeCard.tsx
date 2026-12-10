import Image from 'next/image'
import Link from 'next/link'
import { ImageIcon } from '@phosphor-icons/react/ssr'
import { SeasonPrice } from '@/components/ui/SeasonPrice'
import { WhenNear } from '@/components/ui/WhenNear'
import type { RangeSummary } from '@/lib/catalogue/listing'
import { cn } from '@/lib/cn'

/** Sizes, not pieces: a range can offer each size with two back styles. */
export const rangeSizeCount = (r: RangeSummary) => new Set(r.products.map((p) => p.axis1Value ?? p.slug)).size

/**
 * One range: its cover photo, name, how many sizes, whether it's made to
 * order, the price it starts from and its colours. Used on the home page, the
 * ranges page and under each range.
 */
export function RangeCard({
  range: r,
  sizes,
  eager = false,
  reveal = false,
  photoClassName,
  fabricCount,
}: {
  range: RangeSummary
  sizes: string
  eager?: boolean
  /** Let the photo settle in its arch as it scrolls in (the home page; globals.css .hw-settle). */
  reveal?: boolean
  /** The photo frame's shape when it isn't square (the home page's featured range). */
  photoClassName?: string
  /** The fabric library's size, for made-to-order ranges. */
  fabricCount?: number
}) {
  const count = rangeSizeCount(r)
  // The piece the "from" price belongs to, so a range's footstool (no offer) is never shown with the £50 off.
  const cheapest = r.products.reduce<(typeof r.products)[number] | undefined>((m, p) => (!m || p.price < m.price ? p : m), undefined)
  const image = r.image && (
    <Image
      src={r.image}
      alt={r.imageAlt}
      fill
      loading={eager ? 'eager' : undefined}
      fetchPriority={eager ? 'high' : undefined}
      sizes={sizes}
      className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
    />
  )
  return (
    // A container: narrow cards (two across a phone) stack the price under the name; wider ones set it beside.
    <Link
      href={`/ranges/${r.slug}`}
      className="group @container relative flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-white text-ink no-underline ring-1 ring-line-soft transition-[box-shadow,translate] duration-300 hover:-translate-y-0.5 hover:text-ink hover:shadow-[0_14px_30px_-18px_rgb(58_10_18/0.45)]"
    >
      <span className="block bg-gold-cream-tint px-2.5 pt-2.5 sm:px-3 sm:pt-3">
      <span className={cn('hw-niche hw-niche-square bg-stone', reveal && 'hw-settle', photoClassName)}>
        {image ? (
          eager ? (
            image
          ) : (
            <WhenNear className="absolute inset-0">{image}</WhenNear>
          )
        ) : (
          <span className="flex h-full items-center justify-center text-slate">
            <ImageIcon aria-hidden="true" size={28} />
          </span>
        )}
      </span>
      </span>
      <span className="flex flex-1 flex-col gap-1 px-3 pb-3 pt-3 sm:px-4">
        <span className="font-display text-[21px] leading-tight group-hover:text-velvet @[15rem]:text-[24px]">{r.name}</span>
        <span className="text-[14px] leading-snug text-slate">
          {count} {count === 1 ? 'size' : 'sizes'}
          {r.madeToOrder ? ', made to order' : ', ready made'}
        </span>
        <span className="mt-auto pt-2">
          <SeasonPrice list={cheapest?.price ?? r.price} excluded={cheapest?.offerExcluded ?? false} referenceOk={cheapest?.referenceOk ?? false} from stack />
        </span>
      </span>
      {(r.colours.length > 0 || r.madeToOrder) && (
        <span className="flex items-center gap-2 border-t border-line-soft px-3 py-2 sm:px-4">
          {r.colours.length > 0 && (
            <span className="flex shrink-0 items-center gap-1" role="img" aria-label={`Colours: ${r.colours.map((c) => c.name).join(', ')}`}>
              {r.colours.slice(0, 5).map((c) => (
                <span key={c.name} className="size-4 rounded-[4px] ring-1 ring-black/15" style={{ backgroundColor: c.hex ?? '#F5F1EF' }} />
              ))}
            </span>
          )}
          <span className="min-w-0 truncate text-[12px] text-slate sm:text-[13px]">
            {r.madeToOrder && fabricCount ? `${fabricCount} fabrics` : `${r.colours.length} ${r.colours.length === 1 ? 'colour' : 'colours'}`}
          </span>
        </span>
      )}
    </Link>
  )
}

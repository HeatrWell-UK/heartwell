import Link from 'next/link'
import { ProductGrid } from '@/components/catalogue/ProductTile'
import { RangeCard } from '@/components/catalogue/RangeCard'
import { buttonClasses } from '@/components/ui/Button'
import { SaleHeading } from '@/components/offer/SaleHeading'
import { PROMISES } from '@/config/promises'
import { rangesFrom } from '@/lib/catalogue/listing'
import { formatPrice } from '@/lib/format'
import { eventLastDay, eventPhase, offerWords } from '@/lib/offers/event'
import { SeasonPhoto } from './SeasonPhoto'
import { getSeasonProducts } from '@/lib/offers/eligible'
import { getOfferSettings } from '@/lib/offers/server'

/**
 * The season's own pages (Run 3): /christmas, /new-year and /sale. The code
 * and the terms near the top, then the real ranges (or every piece on /sale)
 * at today's real price, with the £50 coming off in the basket. Never a
 * was-price or a percentage.
 */
export async function SeasonLanding({ variant }: { variant: 'christmas' | 'new-year' | 'sale' }) {
  const [products, offers] = await Promise.all([getSeasonProducts(), getOfferSettings()])
  const event = offers.event
  const on = event.enabled && event.mtoAmount > 0
  const code = variant === 'christmas' ? 'CHRISTMAS' : 'NEWYEAR'
  const ranges = rangesFrom(products)
  const title = variant === 'christmas' ? 'Christmas sofa event' : variant === 'new-year' ? 'New Year sofa event' : undefined
  return (
    <div className="pb-16 lg:pb-24">
      <header className="bg-wine text-white">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-10 lg:px-6 lg:py-14">
          <SaleHeading event={event} count={products.length} title={title} />
          {/* Run 6 recovery: a real sofa and the way in on the first screen; the terms just below, all still here. */}
          {variant !== 'sale' && (
            <div className="flex flex-col gap-4">
              <div className="overflow-hidden rounded-[var(--radius-card)] shadow-[0_18px_40px_-20px_rgb(20_2_6/0.7)] ring-1 ring-gold-pale/40">
                <SeasonPhoto christmas={eventPhase(event) === 'christmas'} />
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link href="#ranges" className={buttonClasses({ variant: 'gold', className: 'px-8' })}>
                  Shop the {variant === 'christmas' ? 'Christmas' : 'New Year'} event
                </Link>
                <Link href="/sale" className="text-[15px] font-semibold text-on-wine-link underline hover:text-white">
                  Every sofa and chair in the offer, by price
                </Link>
              </div>
            </div>
          )}
          {on && (
            <details className="group max-w-[44rem] rounded-[var(--radius-card)] bg-white/5 px-4 py-3 ring-1 ring-white/15 lg:open:bg-transparent" open={variant === 'sale'}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[16px] font-semibold text-white [&::-webkit-details-marker]:hidden">
                How the offer works
                <span aria-hidden="true" className="text-gold-light transition-transform group-open:rotate-45">+</span>
              </summary>
            <dl className="mt-2 grid max-w-[44rem] gap-x-6 gap-y-2 text-[15px] leading-snug text-on-wine sm:grid-cols-[auto_1fr]">
              <dt className="font-semibold text-white">Code</dt>
              <dd>
                <strong className="tracking-wider text-gold-light">{variant === 'sale' ? 'CHRISTMAS or NEWYEAR' : code}</strong>, applied for you automatically. Codes
                don’t add more: one offer per piece.
              </dd>
              <dt className="font-semibold text-white">Offer</dt>
              <dd>
                {offerWords(event.mtoAmount)}, made to order or ready-made. Footstools aren’t included. In 14-day windows that renew on your next visit, until {eventLastDay(event)} at
                the latest.
              </dd>
              <dt className="font-semibold text-white">Order</dt>
              <dd>
                Minimum order {formatPrice(offers.minOrder)}. {PROMISES.payment.short}. Free delivery to most of mainland Britain; Devon, Cornwall and the north of
                Scotland pay a delivery charge, shown before you order.{' '}
                <Link href="/delivery-and-returns" className="font-semibold text-on-wine-link underline hover:text-white">
                  Delivery areas
                </Link>
              </dd>
            </dl>
            </details>
          )}
        </div>
      </header>
      <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-8 lg:px-6">
        {on && (
          <p className="text-[15px] text-slate">
            Prices shown are today’s prices. While your offer is live, {formatPrice(event.mtoAmount)} comes off each sofa and chair in your basket.
          </p>
        )}
        {variant === 'sale' ? (
          products.length > 0 ? (
            <ProductGrid products={products} eagerCount={4} />
          ) : (
            <p>Nothing is on sale just now.</p>
          )
        ) : (
          <>
            <h2 id="ranges" className="scroll-mt-16 text-[28px] leading-tight lg:text-[36px]">
              Every range is in the offer
            </h2>
            <ul className="grid grid-cols-2 gap-x-2.5 gap-y-3 sm:gap-4 lg:grid-cols-3 lg:gap-6">
              {ranges.map((r, i) => (
                <li key={r.slug}>
                  <RangeCard range={r} eager={i < 2} sizes="(min-width: 1200px) 384px, (min-width: 1024px) 31vw, 47vw" />
                </li>
              ))}
            </ul>
            <p className="text-[16px]">
              <Link href="/sale" className="font-semibold">
                See all {products.length} sofas and chairs in the offer
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}

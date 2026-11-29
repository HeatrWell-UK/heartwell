import Link from 'next/link'
import { CARE } from '@/config/care'
import { PROMISES } from '@/config/promises'
import { formatPrice } from '@/lib/format'
import type { DeliveryInfo, ProductPageData } from '@/lib/product/types'

/**
 * The product's details, as the content of the product page's tabs (Run 6;
 * before, one accordion under "About …"). Every line the accordion had is
 * here: description and highlights, specifications, delivery and returns with
 * the live extra charges, and care.
 */
const prose = 'flex max-w-[44rem] flex-col gap-3 text-[16px] leading-relaxed text-body-dark'

export function OverviewPanel({ product: p, children }: { product: ProductPageData; children?: React.ReactNode }) {
  return (
    <div className={prose}>
      {p.description?.split(/\n{2,}/).map((para) => <p key={para.slice(0, 40)}>{para}</p>)}
      {p.highlights.length > 0 && (
        <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-gold">
          {p.highlights.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      )}
      {children}
    </div>
  )
}

export function SpecsList({ product: p }: { product: ProductPageData }) {
  return (
    <dl className="grid max-w-[44rem] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] text-[15px]">
      {p.specs.map((row) => (
        <div key={row.label} className="contents">
          <dt className="border-b border-line py-2.5 text-slate">{row.label}</dt>
          <dd className="border-b border-line py-2.5 text-ink">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function CarePanel({ product: p }: { product: ProductPageData }) {
  return (
    <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
      <div className="flex flex-col gap-3">
        <h3 className="text-[22px] leading-tight">Specifications</h3>
        <SpecsList product={p} />
      </div>
      <div className={prose}>
        <h3 className="font-display text-[22px] leading-tight text-ink">Care</h3>
        <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-gold">
          {CARE[p.coverKind].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>
          <Link href="/care-guide">The full care guide</Link>
        </p>
      </div>
    </div>
  )
}

export function DeliveryPanel({ delivery }: { delivery: DeliveryInfo }) {
  return (
    <div className={prose}>
      <p>
        {PROMISES.delivery.long} {PROMISES.delivery.timingLong}
      </p>
      <p>
        Extras you can add at checkout: upstairs delivery {formatPrice(delivery.upstairsFirstFloor)} for the first floor (or any floor with a lift) and{' '}
        {formatPrice(delivery.upstairsPerExtraFloor)} for each floor above it; assembly {formatPrice(delivery.assemblyFee)}; taking your old sofa away{' '}
        {formatPrice(delivery.removalPerSeat)} a seat.
      </p>
      <p>{PROMISES.payment.long}</p>
      <p>{PROMISES.returns.long}</p>
      <p>{PROMISES.guarantee.long}</p>
      <p>
        <Link href="/delivery-and-returns">All the details on delivery and returns</Link>
      </p>
    </div>
  )
}

import { ScissorsIcon } from '@phosphor-icons/react/ssr'
import { ButtonLink } from '@/components/ui/Button'
import Link from 'next/link'
import { FEATURES } from '@/config/features'
import { SAMPLES } from '@/config/samples'
import type { FabricCollection } from '@/lib/catalogue/listing'
import { FabricPicker } from './FabricPicker'

/**
 * "Your sofa, in your fabric": the velvet section with a card of pinked swatches,
 * named the way the fabric picker names them: each the fabric's own photo (the
 * colour shows until it loads), lifting a little when touched, like a sample
 * picked up. Phones read heading, swatches, then the actions; desktops put the
 * swatches beside the words.
 */
export function FabricStory({ collections }: { collections: FabricCollection[] }) {
  const total = collections.reduce((n, c) => n + c.fabrics.length, 0)
  if (total === 0) return null

  return (
    <section aria-labelledby="fabrics" className="hw-velvet mt-14 text-white lg:mt-24">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-14 lg:gap-10 lg:px-6 lg:py-20">
        <div className="flex flex-col gap-4 lg:max-w-[46rem]">
          <h2 id="fabrics" className="text-gold-lit text-[32px] leading-[1.1] lg:text-[46px]">
            Your sofa, in your fabric
          </h2>
          <p className="text-[17px] leading-relaxed text-on-wine">
            Our fabric sofas are made to order in the UK. Choose the shape and size, then any of our {total} fabrics in {collections.length}{' '}
            collections: {new Intl.ListFormat('en-GB').format(collections.map((c) => c.name))}.
          </p>
        </div>

        {/* Run 6 recovery: tap a swatch, see it large in the arch (FabricPicker). */}
        <FabricPicker collections={collections} />

        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          {FEATURES.samples && (
            <p className="flex items-start gap-3 text-[15px] leading-relaxed text-on-wine">
              <ScissorsIcon aria-hidden="true" size={24} className="shrink-0 text-gold-pale" />
              <span>
                Want to feel them first?{' '}
                <Link href={SAMPLES.href} className="font-semibold text-on-wine-link underline hover:text-white">
                  Order fabric samples
                </Link>
                , {SAMPLES.fee} for the set, taken off your sofa when you buy.
              </span>
            </p>
          )}
          <ButtonLink href="/fabrics" variant="gold" block className="sm:w-auto sm:self-start sm:px-10">
            See all {total} fabrics
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}

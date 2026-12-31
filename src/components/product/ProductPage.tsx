// The product page, cached (audit A4). Two routes render it:
// - /products/<slug>, the plain page (and the canonical one), built ahead;
// - /products/<slug>/<sku>[/<fabric>], a colourway or fabric, which the proxy
//   serves for ?variant= and ?fabric= (catalogue ads and shared links), so the
//   colour asked for is in the first paint and the page still comes from the
//   cache. Nothing here reads the address's query or the visitor's cookies:
//   offers, tracking and the basket all work in the browser.

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Breadcrumbs } from '@/components/layout/Breadcrumbs'
import { ProductPurchase, type PurchaseProduct, type SizePlans } from '@/components/product/ProductPurchase'
import { PromiseRows } from '@/components/product/PromiseRows'
import { FitPanel } from '@/components/product/FitPanel'
import { CarePanel, DeliveryPanel, OverviewPanel } from '@/components/product/ProductDetails'
import { ProductTabs } from '@/components/product/ProductTabs'
import { MapPinIcon } from '@phosphor-icons/react/ssr'
import { Reviews } from '@/components/product/Reviews'
import { Videos } from '@/components/product/Videos'
import { FeaturedSofas } from '@/components/home/FeaturedSofas'
import { CONTACT, whatsAppHref } from '@/config/contact'
import { WhatsAppButton } from '@/components/ui/WhatsAppButton'
import { SITE_URL } from '@/config/site'
import { OPEN_GRAPH_BASE } from '@/config/brand'
import { QuestionList } from '@/components/content/QuestionList'
import { productQuestions } from '@/lib/seo/answers'
import { getDeliveryInfo, getProductPage, getShopReviews } from '@/lib/product/load'
import { getCategories, getFabricLibrary, getListing, sentenceCase } from '@/lib/catalogue/listing'
import { categoryHref, trail } from '@/lib/catalogue/tree'
import { pickFabric, pickVariant } from '@/lib/product/helpers'
import { measurementLayout } from '@/lib/product/measurements'
import { breadcrumbJsonLd, fittingTitle, jsonLdString, productDescription, productJsonLd, productSearchName, productSearchTitle, shareImageUrl } from '@/lib/product/seo'
import { unitPrice } from '@/lib/catalogue/pricing'
import type { ProductPageData } from '@/lib/product/types'
import { tierAmount } from '@/lib/offers/paid'
import { getOfferSettings, shopOffers } from '@/lib/offers/server'

/** What the address asked for: a colourway's SKU and a fabric's code, either may be missing. */
export interface ProductChoice {
  slug: string
  variant: string | null
  fabric: string | null
}

/** In a colourway route, a fabric chosen without a colourway (/products/<slug>/-/<fabric>). */
export const NO_VARIANT = '-'

/** Only what the interactive part needs, so the page sends the browser no more than that. */
function purchaseProps(p: ProductPageData): PurchaseProduct {
  const { id, slug, title, typeName, basePrice, wasPrice, referenceOk, madeToOrder, madeInUk, variants, siblings, fabrics, gallery, closeUps, range, offerTier, axis1Value, axis2Value, shape } = p
  return { id, slug, title, typeName, basePrice, wasPrice, referenceOk, madeToOrder, madeInUk, variants, siblings, fabrics, gallery, closeUps, range, offerTier, axis1Value, axis2Value, shape }
}

export async function productMetadata({ slug, variant: sku }: ProductChoice): Promise<Metadata> {
  const product = await getProductPage(slug)
  if (!product) return {}
  const variant = pickVariant(product.variants, sku ?? undefined)
  const image = shareImageUrl(variant?.image ?? product.gallery[0] ?? null)
  const title = productSearchTitle(product)
  const description = productDescription(product)
  // Shared as a product with its price (the page adds og:type, which Next's metadata can't say).
  const share = { locale: OPEN_GRAPH_BASE.locale, siteName: OPEN_GRAPH_BASE.siteName }
  return {
    title: fittingTitle(title),
    description,
    alternates: { canonical: `/products/${product.slug}` },
    openGraph: {
      ...share,
      title,
      description,
      url: `/products/${product.slug}`,
      ...(image ? { images: [{ url: image, width: 1200, height: 630, alt: variant?.colourName ? `${product.title} in ${variant.colourName}` : product.title }] } : {}),
    },
  }
}

export async function ProductPage({ slug, variant: sku, fabric: fabricCode }: ProductChoice) {
  const [product, delivery, tree, offers, listing, fabricLibrary, shopReviews] = await Promise.all([
    getProductPage(slug),
    getDeliveryInfo(),
    getCategories(),
    getOfferSettings(),
    getListing(),
    getFabricLibrary(),
    getShopReviews(),
  ])
  if (!product) notFound()

  const variant = pickVariant(product.variants, sku ?? undefined)
  const fabric = product.madeToOrder ? pickFabric(product.fabrics, fabricCode ?? undefined) : null
  const noun = product.typeName.toLowerCase()
  const name = product.range?.name ?? product.title

  const question = `Hi Heartwell, I have a question about the ${product.title}: ${SITE_URL}/products/${product.slug}`
  // Plain links for the small "ask us" notes; the reviews block gets the full WhatsApp button.
  const askHref = whatsAppHref(question) ?? `mailto:${CONTACT.email}?subject=${encodeURIComponent(product.title)}`
  const ask = CONTACT.whatsAppNumber ? (
    <WhatsAppButton message={question} context="product-reviews" productId={product.id} productName={product.title}>
      Ask us anything on WhatsApp
    </WhatsAppButton>
  ) : (
    <a href={`mailto:${CONTACT.email}?subject=${encodeURIComponent(product.title)}`}>Ask us anything by email</a>
  )

  const categoryNode = product.category ? tree.find((c) => c.slug === product.category?.slug) : undefined
  const crumbs = categoryNode ? trail(tree, categoryNode).map((c) => ({ name: sentenceCase(c.name), href: categoryHref(tree, c) })) : []

  // Each size's top view, from the listing (already cached), for the size cards.
  const plans: SizePlans = Object.fromEntries(
    product.siblings.map((s) => {
      const listed = listing.find((l) => l.slug === s.slug)
      return [s.slug, { plan: listed?.plan ?? null, seats: listed?.seats ?? null }]
    }),
  )

  // The same drawing as "Will it fit?" below, as the photos' last slide.
  const layout = measurementLayout(product.shape, product.dimensions, product.pieces)
  const topView = layout ? { layout, height: product.dimensions.height_cm } : null

  return (
    <article className="pb-14">
      {/* React moves these into the head: a link to the page previews as a product, with the colourway's price. */}
      <meta property="og:type" content="product" />
      <meta property="product:price:amount" content={unitPrice(product.basePrice, variant?.priceAdjustment ?? 0).toFixed(2)} />
      <meta property="product:price:currency" content="GBP" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdString([
            productJsonLd(product, SITE_URL),
            breadcrumbJsonLd([...crumbs.map((c) => ({ name: c.name, path: c.href })), { name: productSearchName(product), path: `/products/${product.slug}` }], SITE_URL),
          ]),
        }}
      />
      <ProductPurchase
        product={purchaseProps(product)}
        initialVariantId={variant?.id ?? null}
        initialFabric={fabric}
        adAmount={tierAmount(product.offerTier, offers.amounts)}
        offers={shopOffers(offers)}
        plans={plans}
        topView={topView}
        crumbs={crumbs.length > 0 ? <Breadcrumbs items={crumbs} onVelvet contained dense /> : null}
        delivery={delivery}
      >
        <PromiseRows />
      </ProductPurchase>

      <div className="mx-auto flex max-w-[1200px] flex-col gap-12 pt-10 lg:gap-20 lg:px-6 lg:pt-20">
        {/* Run 6: the details as four tabs (Loaf). Every line the old "About" accordion and "Will it fit?" panel had is in one of them. */}
        <section aria-labelledby="about" className="flex flex-col gap-4 px-4 lg:px-0">
          <h2 id="about" className="text-[28px] leading-tight lg:text-[36px]">
            About {name}
          </h2>
          <ProductTabs
            label={`About the ${name}`}
            tabs={[
              {
                id: 'overview',
                label: 'Overview',
                content: (
                  <OverviewPanel product={product}>
                    {/* The range page answers "<range> sofa" searches (docs/KEYWORDS.md); without this link most were reached only from /ranges. */}
                    {product.range && product.siblings.length > 1 && (
                      <p className="text-[16px]">
                        <Link href={`/ranges/${product.range.slug}`} className="font-semibold">
                          Every {product.range.name} size, with prices and measurements
                        </Link>
                      </p>
                    )}
                  </OverviewPanel>
                ),
              },
              {
                id: 'dimensions',
                label: 'Dimensions',
                content: <FitPanel shape={product.shape} noun={noun} dimensions={product.dimensions} pieces={product.pieces} note={product.dimensionsNote} askHref={askHref} />,
              },
              { id: 'materials', label: 'Materials and care', content: <CarePanel product={product} /> },
              { id: 'delivery', label: 'Delivery and returns', content: <DeliveryPanel delivery={delivery} /> },
            ]}
          />
        </section>
        <div className="flex flex-col gap-12 px-4 lg:grid lg:grid-cols-[6fr_5fr] lg:gap-16 lg:px-0">
          <div className="flex flex-col gap-12">
            {/* The questions people search for, answered from this piece's own details (docs/KEYWORDS.md). */}
            <QuestionList
              id="questions"
              title={`Questions about the ${name}`}
              items={productQuestions(product, { delivery, fabricCount: product.fabrics.reduce((n, c) => n + c.fabrics.length, 0) })}
            />
          </div>
          <div className="flex flex-col gap-10">
            {CONTACT.visitAddress && (
              <section aria-labelledby="see-it" className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-gold-cream-tint p-5 ring-1 ring-gold-pale/50 lg:p-6">
                <h2 id="see-it" className="text-[24px] leading-tight lg:text-[28px]">
                  See the {name} in {CONTACT.visitAddress.locality}
                </h2>
                <p className="flex items-start gap-2 text-[15px] leading-snug text-slate">
                  <MapPinIcon aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-gold-dark" />
                  {CONTACT.visitAddress.street}, {CONTACT.visitAddress.locality}. Visits by appointment, {CONTACT.visit.days[0]} to {CONTACT.visit.days.at(-1)}, {CONTACT.visit.hours}. Ask us which pieces and fabrics are on show before you come.
                </p>
                <p className="flex flex-wrap gap-x-5 gap-y-2 text-[15px] font-semibold">
                  <Link href="/visit-us">Plan a visit</Link>
                  {CONTACT.whatsAppNumber && (
                    <WhatsAppButton message={`Hi Heartwell, I would like to see the ${product.title} in ${CONTACT.visitAddress.locality}. When can I visit?`} context="product-visit" productId={product.id} productName={product.title}>
                      Book on WhatsApp
                    </WhatsAppButton>
                  )}
                </p>
              </section>
            )}
            <Videos videos={product.videos} title={product.title} />
            <Reviews reviews={product.reviews} stats={product.reviewStats} shopReviews={shopReviews} name={name} ask={ask} />
          </div>
        </div>
        {/* Run 6 recovery: the same cards as the collection pages and the home page. */}
        <div className="-mx-0 lg:-mx-6">
          <FeaturedSofas
            id="related"
            title="You might also like"
            className=""
            products={product.related.map((r) => listing.find((l) => l.slug === r.slug)).filter((l): l is NonNullable<typeof l> => Boolean(l))}
            fabricCount={fabricLibrary.reduce((n, c) => n + c.fabrics.length, 0)}
            total={listing.length}
          />
        </div>
      </div>
    </article>
  )
}

// Search and sharing for product pages: structured data (no ratings until real
// reviews exist, never invented ones), a share image and a plain description.

import { BRAND } from '@/config/brand'
import { CONTACT } from '@/config/contact'
import { POLICIES, PROMISES } from '@/config/promises'
import { formatPrice } from '@/lib/format'
import { fromPrice, unitPrice } from '@/lib/catalogue/pricing'
import { productHref } from './helpers'
import { searchName, searchTitle, type NamedPiece } from './naming'
import type { ProductPageData } from './types'

const CLOUDINARY_PLAIN = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/

/**
 * A 1080×1080 square for catalogue ads, the whole piece kept in frame on the
 * shop's stone background. Links that already carry a transformation are
 * left alone.
 */
export function squareImageUrl(src: string): string {
  const m = CLOUDINARY_PLAIN.exec(src)
  return m ? `${m[1]}c_pad,b_rgb:F5F1EF,w_1080,h_1080,f_jpg,q_auto/${m[2]}` : src
}

/** A 1200×630 share image (Facebook, WhatsApp, iMessage) cut from a product photo. */
export function shareImageUrl(src: string | null): string | null {
  if (!src) return null
  const m = CLOUDINARY_PLAIN.exec(src)
  return m ? `${m[1]}c_pad,b_rgb:F5F1EF,w_1200,h_630,f_jpg,q_auto/${m[2]}` : src
}

function namedPiece(p: ProductPageData): NamedPiece {
  return {
    title: p.title,
    typeName: p.typeName,
    shape: p.shape,
    axis1Value: p.axis1Value,
    axis2Value: p.axis2Value,
    rangeName: p.range?.name ?? null,
    recliner: [p.category?.slug, p.category?.parent?.slug].some((s) => s?.includes('recliner')),
  }
}

/** The page's title: the owner's search title when set, else one with "sofa" and the cover (src/lib/product/naming.ts). */
export function productSearchTitle(p: ProductPageData): string {
  if (p.seoTitle) return p.seoTitle
  return searchTitle({ ...namedPiece(p), variants: p.variants })
}

/**
 * "Ashton 5 Seater Corner Sofa, High Back": the piece's name with the word
 * people search for, without the cover, for the structured data, the
 * breadcrumb and the meta description (the feeds use the same name). The
 * product's own title (orders, OrderFlow, emails) stays as it is.
 */
export function productSearchName(p: ProductPageData): string {
  return p.typeName ? searchName(namedPiece(p)) : p.title
}

export function productPrice(p: ProductPageData): number {
  return fromPrice(p.basePrice, p.variants.map((v) => v.priceAdjustment))
}

/** The meta description until Phase 17C writes one per product. */
export function productDescription(p: ProductPageData): string {
  if (p.seoDescription) return p.seoDescription
  const colours = p.variants.map((v) => v.colourName).filter(Boolean)
  const made = p.madeToOrder ? ' Made to order.' : ''
  const name = productSearchName(p)
  const text = (colourText: string) =>
    `${name}${colourText}, ${formatPrice(productPrice(p))}.${made} ${PROMISES.delivery.brief}. ${PROMISES.payment.short}.`
  // Google shows about 160 characters, so a long colour list becomes a count
  // rather than cutting off how paying works at the end.
  const options = colours.length > 1
    ? [` in ${colours.slice(0, -1).join(', ')} or ${colours.at(-1)}`, ` in ${colours.length} colours`]
    : colours.length
      ? [` in ${colours[0]}`, '']
      : ['']
  return options.map(text).find((t) => t.length <= DESCRIPTION_MAX) ?? text(options.at(-1)!)
}

/** About what Google shows of a meta description. */
export const DESCRIPTION_MAX = 160

/** About what Google shows of a title. */
export const TITLE_MAX = 60

/**
 * A page's <title>. The layout adds " | Heartwell"; where that would push the
 * piece's own words past what Google shows, the shop's name gives way (Google
 * prints the site's name above every result anyway).
 */
export function fittingTitle(title: string): string | { absolute: string } {
  return `${title} | ${BRAND.name}`.length > TITLE_MAX ? { absolute: title } : title
}

/** JSON for a <script type="application/ld+json">, safe to inline. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

// No shippingDetails on the offers (17 October 2026): delivery is free to most
// of mainland Britain but charged in a few postcode areas (delivery_areas), and
// one "free to GB" claim would be wrong there. Google takes delivery costs from
// Merchant Center's settings, by postcode (docs/MERCHANT-CENTER.md).

export function productJsonLd(p: ProductPageData, siteUrl: string) {
  const url = `${siteUrl}/products/${p.slug}`
  // Made-to-order pieces are on sale now and arrive in the same delivery window,
  // so they're in stock, as the Meta and Google feeds say. Google rejects
  // schema.org/MadeToOrder (Rich Results Test, 17 October 2026); the return
  // policy below is what tells it they're made to order.
  const availability = 'https://schema.org/InStock'
  const returns = shopReturnPolicy(siteUrl)
  const images = [...p.variants.map((v) => v.image), ...p.gallery].filter((x): x is string => Boolean(x))
  const description = productDescription(p)
  const name = productSearchName(p)
  return {
    '@context': 'https://schema.org',
    '@type': 'ProductGroup',
    name,
    url,
    productGroupID: p.slug,
    description,
    brand: { '@type': 'Brand', name: BRAND.name },
    ...(images.length ? { image: [...new Set(images)] } : {}),
    // Ratings only from real, approved reviews: nothing at all until the first one.
    ...(p.reviewStats
      ? {
          aggregateRating: { '@type': 'AggregateRating', ratingValue: p.reviewStats.average.toFixed(1), reviewCount: p.reviewStats.count, bestRating: 5, worstRating: 1 },
          review: p.reviews.slice(0, 5).map((r) => ({
            '@type': 'Review',
            author: { '@type': 'Person', name: r.name },
            datePublished: r.date.slice(0, 10),
            reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
            ...(r.title ? { name: r.title } : {}),
            ...(r.comment ? { reviewBody: r.comment } : {}),
          })),
        }
      : {}),
    variesBy: ['https://schema.org/color'],
    hasVariant: p.variants.map((v) => ({
      '@type': 'Product',
      name: v.colourName ? `${name}, ${v.colourName}` : name,
      description,
      sku: v.sku,
      ...(v.colourName ? { color: v.colourName } : {}),
      ...(v.image ? { image: v.image } : {}),
      offers: {
        '@type': 'Offer',
        url: `${siteUrl}${productHref(p.slug, v.sku)}`,
        price: unitPrice(p.basePrice, v.priceAdjustment).toFixed(2),
        priceCurrency: 'GBP',
        availability,
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@type': 'Organization', name: BRAND.name },
        hasMerchantReturnPolicy: returns,
      },
    })),
  }
}

export function breadcrumbJsonLd(items: { name: string; path: string }[], siteUrl: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, item: `${siteUrl}${item.path}` })),
  }
}

/** The pieces on a category page, in the order shown; each address carries its own product data. */
export function itemListJsonLd(items: { name: string; path: string }[], siteUrl: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, url: `${siteUrl}${item.path}` })),
  }
}

const postalAddress = (a: NonNullable<typeof CONTACT.visitAddress>) => ({
  '@type': 'PostalAddress',
  streetAddress: a.street,
  addressLocality: a.locality,
  addressRegion: a.county,
  postalCode: a.postcode,
  addressCountry: 'GB',
})

/** Change-of-mind policy for standard catalogue orders. */
export function shopReturnPolicy(siteUrl: string) {
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'GB',
    returnPolicyCountry: 'GB',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: POLICIES.changeOfMindDays,
    refundType: 'https://schema.org/FullRefund',
    merchantReturnLink: `${siteUrl}/delivery-and-returns`,
  }
}

/** Who runs the shop, for search engines: name, logo, contact, address, profiles and return policy (each only once set). */
export function organizationJsonLd(siteUrl: string) {
  const a = CONTACT.visitAddress
  return {
    '@context': 'https://schema.org',
    '@type': 'OnlineStore',
    '@id': `${siteUrl}/#organization`,
    name: BRAND.name,
    alternateName: BRAND.alternateNames,
    ...(CONTACT.trading.companyName ? { legalName: CONTACT.trading.companyName } : {}),
    url: siteUrl,
    logo: `${siteUrl}/brand/hw-logo.webp`,
    description: BRAND.shortDescription,
    email: CONTACT.email,
    ...(CONTACT.phoneE164 ? { telephone: CONTACT.phoneE164 } : {}),
    ...(a ? { address: postalAddress(a) } : {}),
    areaServed: { '@type': 'Country', name: 'United Kingdom' },
    ...(CONTACT.socials.length ? { sameAs: CONTACT.socials.map((s) => s.url) } : {}),
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer service',
      email: CONTACT.email,
      ...(CONTACT.phoneE164 ? { telephone: CONTACT.phoneE164 } : {}),
      areaServed: 'GB',
      availableLanguage: 'en-GB',
    },
    hasMerchantReturnPolicy: shopReturnPolicy(siteUrl),
    // The Burnley showroom (Visit us).
    ...(a ? { location: { '@id': `${siteUrl}/visit-us#store` } } : {}),
  }
}

/** The site itself, so Google shows "Heartwell" as the site's name in results. */
export function websiteJsonLd(siteUrl: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    name: BRAND.name,
    alternateName: BRAND.alternateNames,
    url: `${siteUrl}/`,
    inLanguage: 'en-GB',
    publisher: { '@id': `${siteUrl}/#organization` },
  }
}

/** The showroom, for local searches ("sofa shop Burnley"): address, map position and opening hours. */
export function storeJsonLd(siteUrl: string, mapHref: string) {
  const a = CONTACT.visitAddress
  if (!a) return null
  const v = CONTACT.visit
  return {
    '@context': 'https://schema.org',
    '@type': 'FurnitureStore',
    '@id': `${siteUrl}/visit-us#store`,
    name: `${BRAND.name} showroom`,
    url: `${siteUrl}/visit-us`,
    image: `${siteUrl}/opengraph-image.jpg`,
    description: `See and sit on ${BRAND.name} sofas and feel the fabrics, by appointment.`,
    email: CONTACT.email,
    ...(CONTACT.phoneE164 ? { telephone: CONTACT.phoneE164 } : {}),
    address: postalAddress(a),
    geo: { '@type': 'GeoCoordinates', latitude: a.geo.latitude, longitude: a.geo.longitude },
    hasMap: mapHref,
    // Days only once the owner confirms them; until then search engines get no hours rather than wrong ones.
    ...(v.days.length ? { openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: v.days, opens: v.opens, closes: v.closes }] } : {}),
    priceRange: '££',
    currenciesAccepted: 'GBP',
    paymentAccepted: 'Cash, Bank transfer',
    parentOrganization: { '@id': `${siteUrl}/#organization` },
  }
}

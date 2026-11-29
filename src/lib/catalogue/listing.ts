import 'server-only'
import { unstable_cache } from 'next/cache'
import { createPublicClient } from '@/lib/supabase/public'
import { SUPABASE_CONFIGURED } from '@/lib/supabase/config'
import { fromPrice } from './pricing'
import { categoryHref, childrenOf, type CategoryNode } from './tree'
import type { ListingProduct } from './listing-types'
import type { Piece } from './clean'
import { measurementLayout } from '@/lib/product/measurements'
import { leadColourway } from './lead'
import { searchName } from '@/lib/product/naming'

/** Cache tag the admin revalidates when the catalogue changes (Phase 12). */
export const CATALOGUE_TAG = 'catalogue'
const FIVE_MINUTES = 300

const bySort = <T extends { sort: number }>(a: T, b: T) => a.sort - b.sort
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null))

/**
 * The whole category tree. Small, and read on every page (menu, footer,
 * breadcrumbs). Empty when the database isn't configured (a local build).
 */
export const getCategories = unstable_cache(
  async (): Promise<CategoryNode[]> => {
    if (!SUPABASE_CONFIGURED) return []
    const { data, error } = await createPublicClient()
      .from('categories')
      .select('id, slug, name, parent_id, sort, description, seo_title, seo_description, image_url')
      .order('sort')
    if (error) throw new Error(`Categories: ${error.message}`)
    return data.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      parentId: c.parent_id,
      sort: c.sort,
      description: c.description,
      seoTitle: c.seo_title,
      seoDescription: c.seo_description,
      imageUrl: c.image_url,
    }))
  },
  ['categories-v2'],
  { revalidate: FIVE_MINUTES, tags: [CATALOGUE_TAG] },
)

/** A tile's photo described as people search: "Ashton 5 Seater Corner Sofa, High Back in grey" (src/lib/product/naming.ts). */
function photoAlt(
  p: { title: string; axis1_value: string | null; axis2_value: string | null; specifications: unknown },
  typeName: string,
  rangeName: string | null,
  colour: string | null,
): string {
  const specs = (p.specifications ?? {}) as Record<string, unknown>
  const name = searchName({
    title: p.title,
    typeName,
    shape: typeof specs.shape === 'string' ? specs.shape : null,
    axis1Value: p.axis1_value,
    axis2Value: p.axis2_value,
    rangeName,
    recliner: false,
  })
  return colour ? `${name} in ${colour.toLowerCase()}` : name
}

/** Every live product, as category pages, search and the home page need it. */
/**
 * Run 6: which products may show their list price struck through (the database
 * decides from product_price_log) and which are left out of offers. Fails safe:
 * before its migration nothing is struck through.
 */
export async function offerFacts(): Promise<{ referenceOk: Set<string>; excluded: Set<string> }> {
  const client = createPublicClient()
  const [ref, tiers] = await Promise.all([
    client.rpc('price_reference_slugs').then((r) => (r.error ? [] : ((r.data ?? []) as string[])), () => [] as string[]),
    client.from('offer_product_tiers').select('tier, product:products!inner(slug)').eq('tier', 'EXCLUDED').then((r) => r.data ?? [], () => []),
  ])
  const excluded = new Set(
    tiers.map((r) => (Array.isArray(r.product) ? r.product[0]?.slug : (r.product as { slug?: string } | null)?.slug)).filter((x): x is string => Boolean(x)),
  )
  return { referenceOk: new Set(ref), excluded }
}

export const getListing = unstable_cache(
  async (): Promise<ListingProduct[]> => {
    if (!SUPABASE_CONFIGURED) return []
    const { data, error } = await createPublicClient()
      .from('products')
      .select(
        `slug, title, base_price, was_price, made_to_order, origin, is_featured, sort, width_cm, depth_cm, height_cm, side_a_cm, side_b_cm, axis1_value, axis2_value, specifications,
         type:product_types(slug, name, filters),
         range:ranges(slug, name, sort, description),
         product_categories(category_id),
         variants:product_variants(sku, colour_name, colour_hex, price_adjustment, image_url, sort)`,
      )
      .order('sort')
    if (error) throw new Error(`Listing: ${error.message}`)
    const { referenceOk, excluded } = await offerFacts()
    return data.map((p) => {
      const specs = (p.specifications ?? {}) as Record<string, unknown>
      const type = one(p.type)
      const range = one(p.range)
      const variants = [...p.variants].sort(bySort)
      const shown = leadColourway(variants, (v) => ({ sku: v.sku, hex: v.colour_hex, image: v.image_url }))
      return {
        slug: p.slug,
        title: p.title,
        typeSlug: type?.slug ?? 'sofa',
        typeName: type?.name ?? 'Sofa',
        typeFilters: Array.isArray(type?.filters) ? (type.filters as string[]) : [],
        rangeSlug: range?.slug ?? null,
        rangeName: range?.name ?? null,
        rangeDescription: range?.description?.trim() || null,
        rangeSort: range?.sort ?? 999,
        sort: p.sort,
        featured: p.is_featured,
        madeToOrder: p.made_to_order,
        madeInUk: p.origin === 'uk',
        price: fromPrice(p.base_price, variants.map((v) => v.price_adjustment)),
        wasPrice: p.was_price === null ? null : fromPrice(p.was_price, variants.map((v) => v.price_adjustment)),
        referenceOk: referenceOk.has(p.slug),
        offerExcluded: excluded.has(p.slug),
        widthCm: p.width_cm,
        depthCm: p.depth_cm,
        heightCm: p.height_cm,
        plan: measurementLayout(
          typeof specs.shape === 'string' ? specs.shape : null,
          { width_cm: p.width_cm, depth_cm: p.depth_cm, height_cm: null, side_a_cm: p.side_a_cm, side_b_cm: p.side_b_cm },
          Array.isArray(specs.pieces) ? (specs.pieces as Piece[]) : [],
        ),
        shape: typeof specs.shape === 'string' ? specs.shape : null,
        seats: typeof specs.seats === 'number' ? specs.seats : null,
        material: typeof specs.material === 'string' ? specs.material : null,
        reclining: typeof specs.reclining === 'string' ? specs.reclining : null,
        axis1Value: p.axis1_value,
        axis2Value: p.axis2_value,
        categoryIds: p.product_categories.map((pc) => pc.category_id),
        image: shown?.image_url ?? null,
        imageAlt: photoAlt(p, type?.name ?? 'Sofa', range?.name ?? null, shown?.colour_name ?? null),
        colours: variants.filter((v) => v.colour_name).map((v) => ({ name: v.colour_name!, hex: v.colour_hex })),
      }
    })
  },
  ['listing-v6'],
  { revalidate: FIVE_MINUTES, tags: [CATALOGUE_TAG] },
)

export interface NavSection {
  title: string
  /** Category links carry the category's photo (the menu's photo tiles, Run 6). */
  links: { label: string; href: string; image?: string | null }[]
}

/** The shop part of the menu and footer, from the category tree: one section per department. */
export async function getShopNavigation(): Promise<NavSection[]> {
  const tree = await getCategories()
  return childrenOf(tree, null).map((dept) => ({
    title: `Shop ${dept.name.toLowerCase()}`,
    links: [
      ...childrenOf(tree, dept.id).map((c) => ({ label: sentenceCase(c.name), href: categoryHref(tree, c), image: c.imageUrl ?? null })),
      { label: `All ${dept.name.toLowerCase()}`, href: categoryHref(tree, dept) },
    ],
  }))
}

/** "Corner Sofas" -> "Corner sofas", "U-Shaped Sofas" -> "U-shaped sofas". The first letter and "3+2" are kept. */
export function sentenceCase(name: string): string {
  return name.replace(/([\s-])([A-Z])([a-z])/g, (_, s: string, c: string, rest: string) => `${s}${c.toLowerCase()}${rest}`)
}

export interface FabricCollection {
  slug: string
  name: string
  surcharge: number
  /** Every colour on sale; `swatchable` ones can also be posted as samples. */
  fabrics: { id: string; code: string; name: string; hex: string | null; image: string | null; swatchable: boolean }[]
}

/** The fabric library for made-to-order pieces, in display order. */
export const getFabricLibrary = unstable_cache(
  async (): Promise<FabricCollection[]> => {
    if (!SUPABASE_CONFIGURED) return []
    const { data, error } = await createPublicClient()
      .from('material_collections')
      .select('slug, name, surcharge, sort, materials(id, code, name, hex, image_url, sort, is_swatchable)')
      .order('sort')
    if (error) throw new Error(`Fabrics: ${error.message}`)
    return data
      .map((c) => ({
        slug: c.slug,
        name: c.name,
        surcharge: c.surcharge,
        fabrics: [...c.materials].sort(bySort).map((m) => ({ id: m.id, code: m.code, name: m.name, hex: m.hex, image: m.image_url, swatchable: m.is_swatchable })),
      }))
      .filter((c) => c.fabrics.length > 0)
  },
  ['fabric-library-v2'],
  { revalidate: FIVE_MINUTES, tags: [CATALOGUE_TAG] },
)

export interface RangeSummary {
  slug: string
  name: string
  /** The range's introduction, or null. */
  description: string | null
  products: ListingProduct[]
  price: number
  image: string | null
  imageAlt: string
  madeToOrder: boolean
  colours: { name: string; hex: string | null }[]
}

/** Ranges (Verona, Ashton…) built from the listing: their pieces, lowest price and colours. */
export function rangesFrom(listing: ListingProduct[]): RangeSummary[] {
  const groups = new Map<string, ListingProduct[]>()
  for (const p of listing) {
    if (!p.rangeSlug) continue
    groups.set(p.rangeSlug, [...(groups.get(p.rangeSlug) ?? []), p])
  }
  return [...groups.values()]
    .sort((a, b) => (a[0]?.rangeSort ?? 0) - (b[0]?.rangeSort ?? 0))
    .map((products) => {
      const sorted = [...products].sort((a, b) => a.sort - b.sort)
      const cover = sorted.find((p) => p.featured && p.image) ?? sorted.find((p) => p.image) ?? sorted[0]!
      const colours = new Map<string, string | null>()
      for (const p of sorted) for (const c of p.colours) if (!colours.has(c.name)) colours.set(c.name, c.hex)
      return {
        slug: cover.rangeSlug!,
        name: cover.rangeName!,
        description: cover.rangeDescription,
        products: sorted,
        price: Math.min(...sorted.map((p) => p.price)),
        image: cover.image,
        imageAlt: cover.imageAlt,
        madeToOrder: sorted.some((p) => p.madeToOrder),
        colours: [...colours].map(([name, hex]) => ({ name, hex })),
      }
    })
}

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { VelvetHeader } from './VelvetHeader'
import { CategoryListing } from './CategoryListing'
import { ShapePlan } from './ShapePlan'
import { ShapeRail } from './ShapeRail'
import { formatPrice } from '@/lib/format'
import Link from 'next/link'
import { getCategories, getFabricLibrary, getListing, sentenceCase } from '@/lib/catalogue/listing'
import { QuestionList } from '@/components/content/QuestionList'
import { categoryGuides, categoryQuestions, pricedPieces } from '@/content/categories'
import { getDeliveryInfo } from '@/lib/product/load'
import { SUPABASE_CONFIGURED } from '@/lib/supabase/config'
import { categoryHref, resolveCategory, subtreeIds, trail } from '@/lib/catalogue/tree'
import { breadcrumbJsonLd, fittingTitle, itemListJsonLd, jsonLdString } from '@/lib/product/seo'
import { SITE_URL } from '@/config/site'
import { WhatsAppTopic } from '@/components/whatsapp/WhatsAppTopic'

// Cached (audit A4): the routes are built ahead and rebuilt at most every five
// minutes, and nothing here reads the address's query. Filters and sorting are
// worked out in the browser (CategoryListing); a filtered address serves this
// same page, whose canonical link points search engines at the plain one.
export type CategoryRouteProps = {
  params: Promise<{ department: string; category?: string }>
}

const paragraphs = (text: string | null) => (text ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)

export async function categoryMetadata({ params }: CategoryRouteProps): Promise<Metadata> {
  const { department, category } = await params
  const tree = await getCategories()
  const node = resolveCategory(tree, department, category)
  if (!node) return {}
  return {
    title: fittingTitle(node.seoTitle ?? node.name),
    description: node.seoDescription ?? paragraphs(node.description)[0] ?? undefined,
    alternates: { canonical: categoryHref(tree, node) },
  }
}

/** Every department and category, for building them ahead. */
export async function categoryParams(level: 'department' | 'category'): Promise<{ department: string; category?: string }[]> {
  const tree = await getCategories()
  return tree.flatMap((node) => {
    const [, department, category] = categoryHref(tree, node).split('/')
    if (!department) return []
    if (level === 'department') return category ? [] : [{ department }]
    return category ? [{ department, category }] : []
  })
}

export async function CategoryPage({ params }: CategoryRouteProps) {
  const [{ department, category }, tree, listing, fabrics, delivery] = await Promise.all([
    params,
    getCategories(),
    getListing(),
    getFabricLibrary(),
    SUPABASE_CONFIGURED ? getDeliveryInfo().catch(() => null) : Promise.resolve(null),
  ])
  const node = resolveCategory(tree, department, category)
  if (!node) notFound()

  const path = categoryHref(tree, node)
  const inside = subtreeIds(tree, node.id)
  const products = listing.filter((p) => p.categoryIds.some((id) => inside.has(id)))
  // What the grid and filters need in the browser (not the range's introduction or the drawings).
  const forGrid = products.map((p) => ({ ...p, rangeDescription: null, categoryIds: [], plan: null }))
  const crumbs = trail(tree, node)
    .slice(0, -1)
    .map((c) => ({ name: sentenceCase(c.name), href: categoryHref(tree, c) }))
  const [intro, ...more] = paragraphs(node.description)
  const noun = products.every((p) => p.typeSlug === 'sofa') ? 'sofa' : 'piece'
  // The headline counts and prices the sofas the page is about (the sets on 3+2
  // sets), not a footstool listed with them; the grid still shows everything.
  const priced = pricedPieces(node.slug, products)
  const pricedNoun = priced.length < products.length ? (node.slug === '3-2-sofa-sets' ? 'set' : 'sofa') : noun
  const others = products.length - priced.length
  const from = priced.length ? Math.min(...priced.map((p) => p.price)) : null
  const title = sentenceCase(node.name)
  const titleInSentence = /^[A-Z]-/.test(title) ? title : title.charAt(0).toLowerCase() + title.slice(1)
  // Answers to what people search for about this kind of sofa (src/content/categories.ts).
  const children = tree
    .filter((c) => c.parentId === node.id)
    .map((c) => {
      const ids = subtreeIds(tree, c.id)
      const inside = products.filter((p) => p.categoryIds.some((id) => ids.has(id)))
      const priced = pricedPieces(c.slug, inside)
      return { name: sentenceCase(c.name), href: categoryHref(tree, c), count: inside.length, from: priced.length ? Math.min(...priced.map((p) => p.price)) : 0 }
    })
    .filter((c) => c.count > 0)
  const questions = categoryQuestions(node.slug, { products, delivery, fabricCount: fabrics.reduce((n, c) => n + c.fabrics.length, 0), children })
  const guides = categoryGuides(node.slug)

  return (
    <div className="pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd([...crumbs.map((c) => ({ name: c.name, path: c.href })), { name: title, path }], SITE_URL)) }}
      />
      {products.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdString(itemListJsonLd(products.map((p) => ({ name: p.title, path: `/products/${p.slug}` })), SITE_URL)) }}
        />
      )}
      <WhatsAppTopic message={`Hi Heartwell, I'm looking at your ${titleInSentence} and have a question: ${SITE_URL}${path}`} context="sticky-category" />
      <VelvetHeader
        crumbs={crumbs}
        title={title}
        intro={intro}
        photo={node.imageUrl}
        aside={<ShapePlan slug={node.slug} width={132} className="mb-2 hidden shrink-0 text-gold-pale lg:block" />}
      >
        {from !== null && (
          <p className="text-[16px] text-on-wine lg:text-[17px]">
            {priced.length} {priced.length === 1 ? pricedNoun : `${pricedNoun}s`}, from <span className="font-semibold text-white">{formatPrice(from)}</span>
            {others > 0 && `, plus ${others} other ${others === 1 ? 'piece' : 'pieces'}`}
          </p>
        )}
      </VelvetHeader>
      <div className="mx-auto flex max-w-[1200px] flex-col gap-5 px-4 pt-5 lg:gap-7 lg:px-6 lg:pt-8">
        <ShapeRail tree={tree} node={node} />

        <CategoryListing products={forGrid} path={path} noun={noun} fabricCount={fabrics.reduce((n, c) => n + c.fabrics.length, 0)} />

        {(more.length > 0 || intro) && (
          <section aria-labelledby="about-category" className={`mt-8 max-w-[46rem] border-t border-line pt-8 ${more.length === 0 ? 'lg:hidden' : ''}`}>
            <h2 id="about-category" className="text-[26px] leading-tight lg:text-[30px]">
              About {titleInSentence}
            </h2>
            <div className="mt-3 flex flex-col gap-3 text-[16px] leading-relaxed text-body-dark">
              {intro && <p className="lg:hidden">{intro}</p>}
              {more.map((p) => (
                <p key={p.slice(0, 40)}>{p}</p>
              ))}
            </div>
          </section>
        )}

        <QuestionList id="category-questions" title={`Questions about ${titleInSentence}`} items={questions} structured className="mt-8 max-w-[46rem]" />

        {guides.length > 0 && (
          <nav aria-labelledby="category-guides" className="flex max-w-[46rem] flex-col gap-3 border-t border-line pt-8">
            <h2 id="category-guides" className="text-[22px] leading-tight lg:text-[26px]">
              Guides
            </h2>
            <ul className="flex flex-col gap-2 text-[16px]">
              {guides.map((g) => (
                <li key={g.href}>
                  <Link href={g.href} className="font-semibold">
                    {g.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </div>
  )
}

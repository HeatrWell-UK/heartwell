import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Icon } from '@/components/admin/kit/icons'
import { ProductList, type ProductItem } from '@/components/admin/kit/ProductList'
import { Metric, Metrics, Note, PageHeader } from '@/components/admin/kit/ui'
import { ShowHideButton } from '@/components/admin/ShowHideButton'
import { loadCatalogue, type CatalogueRow } from '@/lib/admin/load-catalogue'
import { dimensionSummary, ISSUE_LABEL } from '@/lib/catalogue/display'
import { formatPrice } from '@/lib/format'

export const metadata: Metadata = { title: 'Products' }
export const dynamic = 'force-dynamic'

const SHOW = ['all', 'live', 'hidden', 'attention'] as const
const SORT = ['range', 'new', 'title'] as const

const inState = (p: CatalogueRow, show: string) => (show === 'live' ? p.is_active : show === 'hidden' ? !p.is_active : show === 'attention' ? p.issues.length > 0 : true)

function toItem(p: CatalogueRow, group: string): ProductItem {
  const colours = p.variants.filter((v) => v.is_active)
  return {
    id: p.id,
    href: `/admin/catalogue/${p.id}`,
    title: p.title,
    photo: p.photo ? <Image src={p.photo} alt="" width={120} height={120} sizes="60px" /> : null,
    meta: [p.type?.name, p.axis1_value, p.axis2_value, dimensionSummary(p)].filter(Boolean).join(' · ') || 'No type or size',
    price: formatPrice(p.base_price),
    was: p.was_price != null && Number(p.was_price) > Number(p.base_price) ? formatPrice(p.was_price) : null,
    colours: colours.map((v) => ({ name: v.colour_name ?? v.sku, hex: v.colour_hex })),
    hidden: !p.is_active,
    flags: [
      ...(p.is_active ? [] : [{ text: 'Hidden', tone: 'quiet' as const }]),
      ...(p.is_featured ? [{ text: 'Featured', tone: 'info' as const }] : []),
      ...(p.made_to_order ? [{ text: 'Made to order', tone: 'quiet' as const }] : []),
      ...p.issues.map((i) => ({ text: ISSUE_LABEL[i], tone: 'action' as const })),
    ],
    group,
    toggle: <ShowHideButton id={p.id} title={p.title} shown={p.is_active} />,
  }
}

export default async function CataloguePage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; show?: string; sort?: string; page?: string; deleted?: string }> }) {
  const params = await searchParams
  const q = (params.q ?? '').trim().slice(0, 60)
  const show = (SHOW as readonly string[]).includes(params.show ?? '') ? params.show! : 'all'
  const sort = (SORT as readonly string[]).includes(params.sort ?? '') ? params.sort! : 'range'
  const { rows, groups, totals } = await loadCatalogue()

  const types = [...new Map(rows.flatMap((r) => (r.type ? [[r.type.slug, r.type.name] as const] : []))).entries()]
  const type = types.some(([slug]) => slug === params.type) ? params.type! : ''
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (p: CatalogueRow) => {
    if ((type && p.type?.slug !== type) || !inState(p, show)) return false
    const hay = [p.title, p.slug, p.range?.name, p.axis1_value, p.axis2_value, ...p.categories, ...p.variants.flatMap((v) => [v.sku, v.colour_name])].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  }
  // Already in range order; the other two orders ignore the ranges.
  const found = groups.flatMap((g) => g.products.filter(matches).map((p) => ({ p, group: g.name })))
  if (sort === 'title') found.sort((a, b) => a.p.title.localeCompare(b.p.title, 'en-GB', { numeric: true }))
  if (sort === 'new') found.sort((a, b) => b.p.created_at.localeCompare(a.p.created_at))

  return (
    <div className="adm-stack">
      <PageHeader
        title="Products"
        intro="Every product, hidden ones included. Changes show in the shop on the next visit."
        actions={
          <>
            <Link href="/admin/catalogue/structure" className="adm-btn">
              Categories and fabrics
            </Link>
            <Link href="/admin/catalogue/new" className="adm-btn" data-kind="primary">
              <Icon name="plus" size={17} /> Add a product
            </Link>
          </>
        }
      />
      {params.deleted && (
        <Note tone="good" role="status">
          Deleted “{params.deleted.slice(0, 120)}”.
        </Note>
      )}
      <Metrics label="The catalogue at a glance" cols={3}>
        <Metric label="In the shop" value={totals.products - totals.hidden} note={totals.hidden ? `${totals.hidden} hidden` : 'Nothing hidden'} />
        <Metric label="Colourways" value={totals.variants} note="Each with its own SKU" />
        <Metric label="Need attention" value={totals.needsAttention} note={totals.needsAttention ? 'Missing a photo or size' : 'Nothing missing'} tone={totals.needsAttention ? 'action' : 'good'} href={totals.needsAttention ? '/admin/catalogue?show=attention' : undefined} />
      </Metrics>
      <ProductList
        base="/admin/catalogue"
        q={q}
        show={show}
        shows={[
          { key: 'all', label: 'All', count: totals.products },
          { key: 'live', label: 'In the shop', count: totals.products - totals.hidden },
          { key: 'hidden', label: 'Hidden', count: totals.hidden },
          { key: 'attention', label: 'Needs attention', count: totals.needsAttention },
        ]}
        type={type}
        types={types.map(([value, label]) => ({ value, label }))}
        sort={sort}
        defaultSort="range"
        items={found.map(({ p, group }) => toItem(p, group))}
        page={Number(params.page) || 1}
      />
    </div>
  )
}

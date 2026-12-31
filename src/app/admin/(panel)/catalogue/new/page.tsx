import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeftIcon } from '@phosphor-icons/react/ssr'
import { ProductForm } from '@/components/admin/ProductForm'
import { loadEditorOptions, loadProduct } from '@/lib/admin/load-catalogue'
import { copyDraft, draftFromRow, emptyDraft } from '@/lib/admin/catalogue-form'
import { PageHeader } from '@/components/admin/kit/ui'

export const metadata: Metadata = { title: 'New product' }
export const dynamic = 'force-dynamic'

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ type?: string; copy?: string }> }) {
  const { type, copy } = await searchParams
  const options = await loadEditorOptions()
  const source = copy ? await loadProduct(copy) : null
  const fieldsOf = (slug: string) => options.types.find((t) => t.slug === slug)?.fields ?? []
  const initial = source
    ? copyDraft(draftFromRow(source, fieldsOf(source.type?.slug ?? '')))
    : emptyDraft(options.types.find((t) => t.slug === type)?.slug ?? options.types[0]?.slug ?? '')

  return (
    <div className="adm-stack">
      <PageHeader title={source ? `Copy of ${source.title}` : 'New product'} intro={source ? 'Everything is copied except the SKUs. It starts hidden, so nothing shows in the shop until you tick “Shown in the shop”.' : 'Choose the type first: it decides the Specifications fields. A new kind of product (a coffee table, a bed) needs its type adding under Structure first.'} crumbs={[{ href: '/admin/catalogue', label: 'Products' }]} />
      <ProductForm initial={initial} options={options} />
    </div>
  )
}

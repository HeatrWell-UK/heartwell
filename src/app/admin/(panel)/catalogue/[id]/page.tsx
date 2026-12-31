import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowSquareOutIcon } from '@phosphor-icons/react/ssr'
import { PageHeader } from '@/components/admin/kit/ui'
import { ProductForm } from '@/components/admin/ProductForm'
import { ProductDangerZone } from '@/components/admin/ProductDangerZone'
import { loadEditorOptions, loadProduct } from '@/lib/admin/load-catalogue'
import { draftFromRow, savedNote } from '@/lib/admin/catalogue-form'

export const metadata: Metadata = { title: 'Edit product' }
export const dynamic = 'force-dynamic'

export default async function EditProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; removed?: string; hidden?: string }> }) {
  const [{ id }, { saved, removed, hidden }] = await Promise.all([params, searchParams])
  const [product, options] = await Promise.all([loadProduct(id), loadEditorOptions()])
  if (!product) notFound()
  const fields = options.types.find((t) => t.slug === product.type?.slug)?.fields ?? []

  return (
    <div className="adm-stack">
      <PageHeader
        title={product.title}
        crumbs={[{ href: '/admin/catalogue', label: 'Products' }]}
        intro={product.is_active ? 'In the shop.' : 'Hidden from the shop.'}
        actions={
          <>
            <Link href={`/admin/catalogue/new?copy=${product.id}`} className="adm-btn">
              Copy as a new product
            </Link>
            {product.is_active && (
              <a href={`/products/${product.slug}`} target="_blank" rel="noopener" className="adm-btn">
                View in the shop <ArrowSquareOutIcon aria-hidden="true" size={16} />
              </a>
            )}
          </>
        }
      />
      {/* Keyed by the last change, so after a save the form reloads what the database now holds. */}
      <ProductForm
        key={product.updated_at}
        initial={draftFromRow(product, fields)}
        options={options}
        orderedVariantIds={product.orderedVariantIds}
        priceLog={product.priceLog}
        savedNote={saved ? savedNote(Number(removed) || 0, Number(hidden) || 0) : null}
      />
      <ProductDangerZone id={product.id} title={product.title} isActive={product.is_active} orderCount={product.orderCount} />
    </div>
  )
}

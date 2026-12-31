import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PrintButton } from '@/components/admin/ClientButtons'
import { getOrder } from '@/lib/admin/load-orders'
import { toEmailData } from '@/lib/admin/order-view'
import { offerName } from '@/lib/email/order-emails'
import { receiptDay, receiptWords } from '@/lib/email/receipt'
import { formatPrice } from '@/lib/format'
import { CONTACT } from '@/config/contact'

export const metadata: Metadata = { title: 'Receipt' }
export const dynamic = 'force-dynamic'

/** What the customer keeps: the order, the money and the guarantee. The email sends the same words. */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const order = await getOrder((await params).id)
  if (!order) notFound()
  const view = toEmailData(order)
  const words = receiptWords(view, order.status, order.delivered_at)
  const ordered = receiptDay(order.created_at)
  const row = (label: string, value: string) => (
    <div key={label} className="flex justify-between gap-4 py-0.5">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-4">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/orders/${order.id}`} className="flex min-h-11 items-center text-sm font-semibold text-zinc-600">
          ← Back to {order.reference}
        </Link>
        <PrintButton />
      </div>

      <article className="flex flex-col gap-6 rounded-xl bg-white p-6 text-[15px] text-black shadow-sm ring-1 ring-zinc-200 print:rounded-none print:p-0 print:shadow-none print:ring-0">
        <header className="flex items-start justify-between gap-4 border-b-2 border-black pb-3">
          <div>
            <p className="font-display text-3xl font-bold">Heartwell</p>
            <h1 className="text-sm">{words.title}</h1>
          </div>
          <div className="text-right">
            <p className="font-mono text-2xl font-bold">{order.reference}</p>
            {ordered && <p className="text-sm">Ordered {ordered}</p>}
            {order.is_test && <p className="text-sm font-bold">TEST ORDER</p>}
          </div>
        </header>

        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider">Customer</h2>
          <p className="mt-1 text-lg font-semibold">{view.customerName}</p>
          <p>{view.shippingAddress}</p>
          <p>{view.postcode}</p>
        </section>

        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-black text-xs uppercase tracking-wider">
              <th className="py-1.5 pr-2 font-bold">Qty</th>
              <th className="py-1.5 pr-2 font-bold">Item</th>
              <th className="py-1.5 text-right font-bold">Price</th>
            </tr>
          </thead>
          <tbody>
            {view.items.map((i, n) => (
              <tr key={n} className="border-b border-zinc-300 align-top">
                <td className="py-2 pr-2 font-bold">{i.quantity}</td>
                <td className="py-2 pr-2">
                  <span className="font-semibold">{i.title}</span>
                  {i.option && (
                    <>
                      <br />
                      {i.option}
                    </>
                  )}
                </td>
                <td className="py-2 text-right tabular-nums">{formatPrice(i.unitPrice * i.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto w-full max-w-sm">
          {row('Items', formatPrice(view.itemsSubtotal))}
          {view.discountAmount > 0 && row(offerName({ ...view, offerSource: order.offer_source }), `−${formatPrice(view.discountAmount)}`)}
          {row(view.delivery.label, view.delivery.amount > 0 ? formatPrice(view.delivery.amount) : 'Free')}
          {view.extras.map((e) => row(`${e.label}${e.detail ? ` (${e.detail})` : ''}`, formatPrice(e.amount)))}
          <div className="mt-1 flex justify-between gap-4 border-t border-black pt-1.5 text-lg font-bold">
            <dt>Order total</dt>
            <dd className="tabular-nums">{formatPrice(view.totalAmount)}</dd>
          </div>
        </dl>

        <section className="rounded-lg border-2 border-black p-4">
          <p className="text-xs font-bold uppercase tracking-wider">{words.paymentHeading}</p>
          {words.amount !== null && <p className="font-display text-3xl font-bold">{formatPrice(words.amount)}</p>}
          <p className="text-sm">{words.paymentNote}</p>
        </section>

        {words.guarantee && <p className="text-sm">{words.guarantee}</p>}

        <footer className="border-t border-zinc-300 pt-2 text-xs">
          Heartwell · {CONTACT.phoneDisplay ? `${CONTACT.phoneDisplay} · ` : ''}
          {CONTACT.email}
        </footer>
      </article>
    </div>
  )
}

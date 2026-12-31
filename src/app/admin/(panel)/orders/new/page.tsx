import type { Metadata } from 'next'
import { PageHeader } from '@/components/admin/kit/ui'
import { ManualOrderForm } from '@/components/admin/OrderForms'
import { orderPickers } from '@/lib/admin/load-orders'
import { WA_REFERENCE } from '@/lib/whatsapp/handoff'
import { VISIT_REFERENCE } from '@/lib/attribution/visit'

export const metadata: Metadata = { title: 'New order' }
export const dynamic = 'force-dynamic'

/**
 * An order that came in on WhatsApp or by phone. Prices default to the
 * catalogue, can be agreed per line, and the database works out the totals.
 * With the customer's HW-WA reference, or the HW-V reference of the website
 * visit staff found (by time, or the phone or email they gave before), the
 * order is linked to that visit and the ad that brought them, and its Purchase
 * tells Meta so.
 */
export default async function NewOrderPage({ searchParams }: { searchParams: Promise<{ wa?: string; visit?: string }> }) {
  const [{ variants, fabrics }, { wa, visit }] = await Promise.all([orderPickers(), searchParams])
  // From Leads → "Take this order": WhatsApp taps (HW-WA), basket reminders and samples (HW-V).
  const reference = wa && WA_REFERENCE.test(wa.toUpperCase()) ? wa.toUpperCase() : visit && VISIT_REFERENCE.test(visit.toUpperCase()) ? visit.toUpperCase() : ''
  return (
    <div className="adm-stack mx-auto max-w-3xl">
      <PageHeader title="WhatsApp or phone order" crumbs={[{ href: '/admin/orders', label: 'Orders' }]} intro="Prices start from the shop’s own and can be agreed line by line." />
      <div className="adm-panel p-4 lg:p-6">
        <ManualOrderForm variants={variants} fabrics={fabrics} initialReference={reference} />
      </div>
    </div>
  )
}

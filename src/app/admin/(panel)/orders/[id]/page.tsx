import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CalendarBlankIcon, EnvelopeSimpleIcon, MapPinIcon, NoteIcon, PhoneIcon, TruckIcon, WarningIcon } from '@phosphor-icons/react/ssr'
import { PageHeader, Steps } from '@/components/admin/kit/ui'
import { OrderStatusBadge, SOURCE_LABEL, Tag } from '@/components/admin/OrderBits'
import { CopyButton } from '@/components/admin/ClientButtons'
import { ActButton } from '@/components/admin/ActButton'
import { EditOrderPanel } from '@/components/admin/OrderForms'
import { LinkVisitForm } from '@/components/admin/LinkVisitForm'
import { VisitCard } from '@/components/admin/VisitFinder'
import { OwnVisitConfirm, WhatsappFirstContact, type OwnVisitCheck } from '@/components/admin/SourceTools'
import type { FoundVisit } from '@/lib/admin/visits'
import { getOrder, lineOption, orderPickers } from '@/lib/admin/load-orders'
import { ALLOWED_MOVES, canHold, dualTime, HOLD_REASONS, holdMessage, isStatus, NEXT_STEP, stageAheadOfStatus, STATUS_LABEL, statusMessage, whatsAppTo, type OrderStatus } from '@/lib/admin/orders'
import { toEmailData } from '@/lib/admin/order-view'
import { confirmRequestMessage, copyBlock } from '@/lib/email/order-emails'
import { outboxAction, verifyOrder } from '../../tracking/actions'
import { OrderSignals } from '@/components/admin/OrderSignals'
import { deadlineText, SIGNAL_LABEL, signalOf, type ClassifiedRow } from '@/lib/admin/conversions'
import { purchaseWindow, purchaseWindowText, OUTBOX_NOTE } from '@/lib/tracking/purchase-window'
import ConfirmSubmit from '@/components/admin/kit/ConfirmSubmit'
import { formatPrice } from '@/lib/format'
import { formatDeliveryDate } from '@/lib/delivery/window'
import { floorName } from '@/lib/delivery/pricing'
import { SITE_URL } from '@/config/site'
import { addNote, askForReview, emailReceipt, changeStatus, deleteTestOrder, setAttribution, setDeposit, setHold, setTestFlag } from '../actions'
import { sendToOrderFlow } from '../../settings/orderflow-actions'
import { pushVerdict, type PushRow } from '@/lib/admin/orderflow'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Order' }
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ moved?: string; done?: string; error?: string }> }

const ERRORS: Record<string, string> = {
  REASON_NEEDED: 'Give a reason when cancelling; it goes in the customer’s email.',
  TYPE_DELETE: 'Type DELETE to confirm.',
  NOT_A_TEST_ORDER: 'Only test orders can be deleted. Cancel a real order instead.',
  NOT_AUTHORISED: 'Please sign in again.',
  EMPTY_NOTE: 'Write the note first.',
  BAD_SOURCE: 'Choose a source from the list.',
  ORDER_CANCELLED: 'Cancelled orders can’t be changed.',
  BAD_STATUS_CHANGE: 'That status change isn’t allowed.',
  BAD_DEPOSIT: 'Enter the deposit in pounds, like 100.',
  DEPOSIT_TOO_HIGH: 'The deposit can’t be more than the order’s total.',
  HOLD_REASON_NEEDED: 'Pick why it’s on hold, or write a note.',
  HOLD_NOT_OPEN: 'Only a waiting or confirmed order can be put on hold.',
  NOT_ON_HOLD: 'This order isn’t on hold.',
}
const DONE: Record<string, string> = {
  note: 'Note added.',
  source: 'Source saved.',
  test_on: 'Marked as a test order. It won’t count anywhere.',
  test_off: 'No longer a test order.',
  created: 'Order saved.',
  deposit: 'Deposit saved. The driver collects the rest.',
  held: 'On hold, back in Waiting. Nothing is delivered until it’s confirmed again.',
  released: 'Hold released. It’s still waiting: mark it confirmed when they’re sure.',
}
const EVENT_LABEL: Record<string, string> = {
  placed: 'Placed',
  status_changed: 'Status changed',
  details_updated: 'Details updated',
  test_flag_changed: 'Test flag changed',
  note: 'Note',
  held: 'Put on hold',
  hold_released: 'Hold released',
  verified: 'Verified by staff',
}

export default async function OrderPage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams])
  const db = await createClient()
  const [order, pickers, pushLog] = await Promise.all([getOrder(id), orderPickers(), db.rpc('admin_orderflow_log', { p_order_id: id })])
  if (!order) notFound()

  // The website visit behind the order, and whether Meta has its Purchase yet.
  const [visitResult, purchaseResult, signalsResult] = await Promise.all([
    order.arrival_id ? db.rpc('find_visits', { p_input: { arrival_id: order.arrival_id, include_tests: true } }) : null,
    db.from('conversion_outbox').select('id, status, note').eq('order_id', order.id).eq('platform', 'meta').eq('event_name', 'Purchase').maybeSingle(),
    // Run 25: this order's signals as the database classifies them (same source as Conversions).
    db.rpc('admin_conversion_overview'),
  ])
  // Run 19B: staff-confirmed source links and their audit trail.
  const [ownVisit, sourceLog] = await Promise.all([db.rpc('own_visit_check', { p_order_id: order.id }), db.rpc('order_source_log', { p_order_id: order.id })])
  const ownCheck = (ownVisit.data ?? { eligible: false }) as unknown as OwnVisitCheck
  const audit = ((sourceLog.data ?? []) as unknown as { at: string; kind: string; method: string; confidence: string; reference: string | null }[])
  const linkedVisit = ((visitResult?.data as { visits?: FoundVisit[] } | null)?.visits ?? [])[0] ?? null
  const manualOrder = order.source === 'whatsapp' || order.source === 'phone'
  const purchase = purchaseResult.data
  const overview = (signalsResult.data ?? null) as unknown as { at: string; rows: ClassifiedRow[] } | null
  const signalRows = (overview?.rows ?? []).filter((r) => r.order_id === order.id)
  const signalNow = overview?.at ? new Date(overview.at) : new Date()
  const verifyDeadlines = signalRows.filter((r) => r.class === 'needs_verification' && r.expires_at && Date.parse(r.expires_at) > signalNow.getTime())
  const analyticsText = order.source !== 'website' ? 'not recorded (phone or WhatsApp order)' : order.ga_client_id ? 'allowed at checkout' : 'not given at checkout'
  const purchaseGone = purchase?.status === 'sent' || purchase?.status === 'sending'
  // Purchases go to Meta only by hand (owner, 15 November 2026): a button here and on the Tracking page.
  const purchaseWaiting = purchase && ['pending', 'held', 'failed'].includes(purchase.status)

  const status = (isStatus(order.status) ? order.status : 'pending_cod') as OrderStatus
  const next = NEXT_STEP[status]
  const view = toEmailData(order)
  const links = { trackUrl: `${SITE_URL}/track-order`, confirmRequest: confirmRequestMessage(view, `${SITE_URL}/confirm-order/${order.id}`) }
  const msgOrder = { reference: order.reference ?? '', customerName: order.customer_name, customerPhone: order.customer_phone, totalAmount: order.total_amount - order.deposit_paid, cancellationReason: order.cancellation_reason }
  const moved = sp.moved && isStatus(sp.moved) ? sp.moved : null
  const held = Boolean(order.held_at)
  const needsVerify = !order.is_test && !order.held_at && !order.staff_verified_at && (status === 'confirmed' || status === 'delivered')
  const tellText = held ? holdMessage(msgOrder, `${SITE_URL}/confirm-order/${order.id}`) : statusMessage(msgOrder, status, links)
  const tell = whatsAppTo(order.customer_phone, tellText)
  const ahead = stageAheadOfStatus({ status: order.status, confirmedAt: order.confirmed_at, processingAt: order.processing_at, shippedAt: order.shipped_at, deliveredAt: order.delivered_at })
  const pushes = ((pushLog.data ?? []) as unknown as (PushRow & { pushed_at: string; manual: boolean })[])

  const timeline: [string, string | null][] = [
    ['Placed', order.created_at],
    [`Confirmed${order.confirmed_by ? ` by ${order.confirmed_by === 'customer' ? 'the customer' : 'staff'}` : ''}`, order.confirmed_at],
    [`On hold${order.hold_reason ? `: ${order.hold_reason}` : ''}`, order.held_at],
    ['Delivered', order.delivered_at],
    [`Cancelled${order.cancellation_reason ? `: ${order.cancellation_reason}` : ''}`, order.cancelled_at],
  ]
  const placed = dualTime(order.created_at)
  const card = 'adm-panel p-4 lg:p-5'

  return (
    <div className="adm-stack">
      <PageHeader
        title={<span className="font-mono">{order.reference}</span>}
        crumbs={[{ href: '/admin/orders', label: 'Orders' }]}
        intro={
          <>
            <strong className="text-lg tabular-nums text-zinc-900">{formatPrice(order.total_amount)}</strong>
            {order.deposit_paid > 0 && ` · ${formatPrice(order.total_amount - order.deposit_paid)} to collect, ${formatPrice(order.deposit_paid)} deposit paid`}
            {placed && ` · placed ${placed.uk} UK, ${placed.pk} PK`}
          </>
        }
      >
        <OrderStatusBadge status={order.status} />
        {order.source !== 'website' && <Tag tone="source">{SOURCE_LABEL[order.source] ?? order.source}</Tag>}
        {held && <Tag tone="hold">Hold</Tag>}
        {order.has_made_to_order && <Tag tone="warn">Made to order: ring to confirm</Tag>}
        {order.is_test && <Tag tone="test">Test{order.test_reason ? `: ${order.test_reason}` : ''}</Tag>}
      </PageHeader>

      {sp.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 ring-1 ring-red-200">
          {ERRORS[sp.error] ?? `That didn’t work (${sp.error}).`}
        </p>
      )}
      {sp.done && DONE[sp.done] && <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-200">{DONE[sp.done]}</p>}
      {moved && (
        <div className="flex flex-col gap-2 rounded-lg bg-emerald-50 px-4 py-3 ring-1 ring-emerald-200">
          <p className="text-sm font-semibold text-emerald-900">
            Marked {STATUS_LABEL[moved].toLowerCase()}.{' '}
            {['confirmed', 'delivered', 'cancelled'].includes(moved)
              ? order.customer_email
                ? 'The customer has been emailed.'
                : 'No email on this order, so let them know on WhatsApp.'
              : ''}
          </p>
          {tell && (
            <a href={tell} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:text-white">
              Tell {order.customer_name.split(/\s+/)[0]} on WhatsApp
            </a>
          )}
        </div>
      )}

      {ahead && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
          <WarningIcon aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
          <span>
            <strong>Check the status.</strong> It was marked {STATUS_LABEL[ahead.status].toLowerCase()} on {dualTime(ahead.at)?.uk} UK, but now shows{' '}
            {STATUS_LABEL[status].toLowerCase()}. Use the next step below to put it right, unless moving it back was intended.
          </span>
        </p>
      )}

      <Steps
        label="Order progress"
        steps={[
          { label: 'Placed', done: true, at: order.created_at },
          { label: order.confirmed_by === 'customer' ? 'Confirmed by customer link' : 'Confirmed by staff', done: Boolean(order.confirmed_at) && status !== 'pending_cod', at: order.confirmed_at },
          { label: 'Verified by staff', done: Boolean(order.staff_verified_at), at: order.staff_verified_at },
          { label: 'Delivered', done: status === 'delivered', at: order.delivered_at },
        ].map((x) => ({ label: x.label, done: x.done, note: x.done ? (dualTime(x.at) ? `${dualTime(x.at)!.uk} UK` : '') : status === 'cancelled' ? 'Cancelled' : 'Not yet' }))}
      />

      <div className="adm-order-page">
        <div className="act">
          <section id="next-step" aria-label="Next step" className={`${card} flex flex-col gap-2 scroll-mt-4`}>
            <h2>Next step</h2>
            {!order.is_test && !held && !order.staff_verified_at && (status === 'confirmed' || status === 'delivered') && (
              <div className="flex flex-col gap-2 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-300" data-verify-step="">
                <p className="text-[15px] font-bold text-amber-950">Step needed: verify this order with the customer</p>
                <p className="text-sm text-amber-950">
                  {order.confirmed_by === 'customer' ? 'The customer confirmed it themselves on their own link, which doesn’t count as staff verification. ' : ''}
                  Speak to them (call or WhatsApp). If the order is right, press Verify. Only verified orders can send a Purchase to Meta or Google. Your name and the time are recorded.
                </p>
                {verifyDeadlines.length > 0 && (
                  <ul className="text-sm text-amber-950">
                    {verifyDeadlines.map((r) => (
                      <li key={`${r.platform}-${r.event_name}`}>
                        <strong>{SIGNAL_LABEL[signalOf(r)!]}</strong> deadline: {deadlineText(r.expires_at, signalNow)}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <ActButton act={verifyOrder.bind(null, order.id)} label="Verify: I’ve spoken to the customer" tone="primary" confirm={`Verify ${order.reference}? You’ve spoken to the customer and the details are right.`} />
                </div>
              </div>
            )}
            {held && (
              <div className="flex flex-col gap-2 rounded-lg bg-sky-50 px-3 py-2.5 text-sm text-sky-950 ring-1 ring-sky-200">
                <p>
                  <strong>On hold</strong>
                  {order.hold_reason ? `: ${order.hold_reason}` : ''}
                  {dualTime(order.held_at) ? ` (since ${dualTime(order.held_at)!.uk} UK)` : ''}. It stays in Waiting and nothing is delivered. When they’re sure, mark it
                  confirmed (that ends the hold), or they can press Confirm on their link.
                </p>
                <form action={setHold}>
                  <input type="hidden" name="id" value={order.id} />
                  <input type="hidden" name="hold" value="false" />
                  <ConfirmSubmit className="min-h-11 rounded-lg bg-white px-4 text-sm font-semibold text-sky-900 ring-1 ring-sky-300">
                    Release hold
                  </ConfirmSubmit>
                </form>
              </div>
            )}
            {next ? (
              <form action={changeStatus}>
                <input type="hidden" name="id" value={order.id} />
                <input type="hidden" name="status" value={next.status} />
                <ConfirmSubmit
                  className={`flex min-h-12 w-full items-center justify-center rounded-lg px-4 font-semibold ${needsVerify ? 'bg-white text-zinc-900 ring-1 ring-zinc-300' : 'bg-zinc-900 text-white'}`}
                >
                  {next.label} →
                </ConfirmSubmit>
              </form>
            ) : (
              <p className="rounded-lg bg-zinc-50 px-3 py-2.5 text-center text-sm font-semibold text-zinc-600">{status === 'cancelled' ? 'Cancelled: no next step.' : 'All done.'}</p>
            )}
            {status === 'pending_cod' && !held && (
              <p className="text-xs text-zinc-500">
                Speak to the customer first. When they confirm with you on the phone or WhatsApp, press Mark confirmed: that one step also records your staff
                verification, so nothing else is needed. If they press Confirm on their own link instead, you’ll still need to verify it here after speaking to them.
              </p>
            )}
            {tell && !moved && (
              <>
              <a href={tell} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-300">
                {held ? 'Tell them it’s on hold, on WhatsApp' : status === 'pending_cod' ? 'Send them their details on WhatsApp' : `WhatsApp ${order.customer_name.split(/\s+/)[0]} about this`}
              </a>
                <details className="text-sm">
                  <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-zinc-700">Read the message first</summary>
                  <p className="whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 text-zinc-700 [overflow-wrap:anywhere]">{tellText}</p>
                </details>
              </>
            )}
            {purchaseWaiting && !order.is_test && !held && order.staff_verified_at && (
              <div className="flex flex-col gap-2 border-t border-zinc-100 pt-3">
                <p className="text-sm text-zinc-700">
                  <strong>Meta Purchase: {purchase.status === 'failed' ? 'failed, not sent' : 'waiting for you'}.</strong> Nothing goes to Meta until you press this.
                  {(() => {
                    const w = purchaseWindow(order.confirmed_at)
                    return w ? <span className={w.urgent || w.expired ? ' font-semibold text-amber-800' : ''}> {purchaseWindowText(w)}.</span> : null
                  })()}
                </p>
                <div className="flex flex-wrap gap-2">
                  <ActButton act={outboxAction.bind(null, purchase.id, 'send_now')} label="Send Purchase to Meta" tone="primary" confirm={`Send ${order.reference}'s Purchase (${formatPrice(order.total_amount)}) to Meta now?`} />
                  <ActButton act={outboxAction.bind(null, purchase.id, 'skip')} label="Don’t send" tone="danger" confirm="Skip this Purchase? Meta will never get it." />
                </div>
              </div>
            )}
            {purchaseWaiting && !order.is_test && held && <p className="text-xs text-zinc-500">The Meta Purchase waits until it’s confirmed again.</p>}
            {purchaseGone && <p className="text-xs text-zinc-500">Meta has this order’s Purchase.</p>}
            {purchase?.note && OUTBOX_NOTE[purchase.note] && <p className="text-xs font-semibold text-amber-800">{OUTBOX_NOTE[purchase.note]}</p>}
            {canHold(status) && !held && (
              <details className="border-t border-zinc-100 pt-3">
                <summary className="cursor-pointer text-sm font-semibold text-zinc-700">Put on hold</summary>
                <form action={setHold} className="mt-3 flex flex-col gap-2">
                  <input type="hidden" name="id" value={order.id} />
                  <input type="hidden" name="hold" value="true" />
                  <p className="text-xs text-zinc-500">
                    For a customer you can’t reach, or who asked to wait until they’re sure.
                    {status === 'confirmed' ? ' It goes back to Waiting, marked Hold (OrderFlow sees it as waiting too), until it’s confirmed again.' : ' It stays in Waiting, marked Hold.'}
                  </p>
                  <fieldset className="flex flex-col">
                    <legend className="sr-only">Why it’s on hold</legend>
                    {HOLD_REASONS.map((r, i) => (
                      <label key={r} className="flex min-h-11 items-center gap-2 text-sm">
                        <input type="radio" name="reason" value={r} defaultChecked={i === 0} className="size-5" />
                        {r}
                      </label>
                    ))}
                  </fieldset>
                  <label htmlFor="hold-note" className="sr-only">
                    Note
                  </label>
                  <input id="hold-note" name="note" maxLength={200} placeholder="Note (optional): when to try again…" className="min-h-11 rounded-lg border border-zinc-300 px-3 text-[16px]" />
                  <ConfirmSubmit question="Put this order on hold? It stays open and nothing is delivered until it is confirmed again." className="min-h-11 rounded-lg bg-sky-800 px-4 text-sm font-semibold text-white">
                    Put on hold
                  </ConfirmSubmit>
                </form>
              </details>
            )}
          </section>

          <section aria-label="Customer" className={`${card} flex flex-col gap-2.5 text-[15px]`}>
            <h2>Customer</h2>
            <p className="text-lg font-semibold">{order.customer_name}</p>
            <p className="flex items-center gap-2">
              <PhoneIcon aria-hidden="true" size={18} className="text-zinc-400" />
              <a href={`tel:${order.customer_phone.replace(/\s/g, '')}`} className="font-semibold text-zinc-900">
                {order.customer_phone}
              </a>
              {whatsAppTo(order.customer_phone) && (
                <a href={whatsAppTo(order.customer_phone)!} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-emerald-700">
                  WhatsApp
                </a>
              )}
            </p>
            {order.customer_email && (
              <p className="flex items-center gap-2 break-all">
                <EnvelopeSimpleIcon aria-hidden="true" size={18} className="shrink-0 text-zinc-400" />
                <a href={`mailto:${order.customer_email}`} className="text-zinc-900">
                  {order.customer_email}
                </a>
              </p>
            )}
            <p className="flex items-start gap-2">
              <MapPinIcon aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-zinc-400" />
              <span>
                {addressWithoutPostcode(order.shipping_address, order.postcode)}, <strong>{order.postcode}</strong>
              </span>
            </p>
            {order.preferred_delivery_date && (
              <p className="flex items-center gap-2 font-semibold">
                <CalendarBlankIcon aria-hidden="true" size={18} className="text-amber-600" />
                Wants delivery on {formatDeliveryDate(order.preferred_delivery_date)}
              </p>
            )}
            {order.special_instructions && (
              <p className="flex items-start gap-2">
                <NoteIcon aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-zinc-400" />
                {order.special_instructions}
              </p>
            )}
            {order.whatsapp_reference && <p className="text-sm text-zinc-500">WhatsApp reference {order.whatsapp_reference}</p>}
          </section>

          {status === 'delivered' && (
            <section aria-labelledby="review" className={`${card} flex flex-col gap-2`}>
              <h2 id="review" className="font-semibold">
                Review
              </h2>
              <p className="text-sm text-zinc-600">
                {order.review_request_sent_at
                  ? `Review email sent ${dualTime(order.review_request_sent_at)?.uk}.`
                  : order.customer_email
                    ? 'The review email goes automatically three days after delivery (about 10am).'
                    : 'No email address, so no review email. Send the review link by WhatsApp if they’d like to leave one.'}
              </p>
              {order.customer_email && (
                <ActButton
                  act={askForReview.bind(null, order.id)}
                  label={order.review_request_sent_at ? 'Send it again' : 'Send the review email now'}
                  confirm={order.review_request_sent_at ? 'They’ve already had one. Send another?' : undefined}
                />
              )}
              <CopyButton text={`${SITE_URL}/review/${order.review_token}`} label="Copy their review link" className="self-start" />
            </section>
          )}
        </div>

        <div className="rec">
          <div className="flex flex-wrap gap-2">
            <CopyButton text={copyBlock(view)} />
            <Link href={`/admin/orders/${order.id}/note`} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-800">
              Delivery note
            </Link>
            <Link href={`/admin/orders/${order.id}/receipt`} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-800">
              {status === 'delivered' ? 'Receipt' : 'Order summary'}
            </Link>
            {order.customer_email && <ActButton act={emailReceipt.bind(null, order.id)} label={status === 'delivered' ? 'Email the receipt' : 'Email the order summary'} confirm={`Email ${status === 'delivered' ? 'the receipt' : 'the order summary'} to ${order.customer_email}?`} />}
            {status !== 'cancelled' && (
              <EditOrderPanel
                orderId={order.id}
                variants={pickers.variants}
                fabrics={pickers.fabrics}
                initial={{
                  name: order.customer_name,
                  phone: order.customer_phone,
                  email: order.customer_email ?? '',
                  address: order.shipping_address,
                  postcode: order.postcode,
                  preferredDate: order.preferred_delivery_date ?? '',
                  notes: order.special_instructions ?? '',
                  deliveryCharge: String(order.delivery_total),
                }}
                initialLines={order.order_items.map((i) => ({ key: i.id, itemId: i.id, variantId: i.variant_id, materialId: i.material_id, quantity: i.quantity, unitPrice: String(i.unit_price), customName: i.custom_title ?? '' }))}
              />
            )}
          </div>

          <section aria-label="Items and money" className={`${card} flex flex-col gap-3`}>
            <h2>Items and money</h2>
            <ul className="flex flex-col divide-y divide-zinc-100">
              {order.order_items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 py-2 text-[15px]">
                  <span className="flex flex-col">
                    <span className="font-semibold">
                      {i.quantity} × {i.custom_title ?? i.title}
                    </span>
                    <span className="text-sm text-zinc-600">{lineOption(i)}</span>
                    <span className="font-mono text-xs text-zinc-500">{i.sku}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatPrice(i.unit_price * i.quantity)}</span>
                </li>
              ))}
            </ul>
            <dl className="flex flex-col gap-1 border-t border-zinc-100 pt-2 text-sm">
              <Row label="Items" value={formatPrice(order.items_subtotal)} />
              {order.discount_amount > 0 && (
                <Row
                  label={
                    order.offer_source === 'welcome'
                      ? 'Welcome offer'
                      : order.offer_source === 'event'
                        ? `Christmas–New Year event${order.promotion_code ? ` (${order.promotion_code})` : ''}${order.discount_tier ? `, other pieces ${order.discount_tier}` : ''}`
                      : `Offer${order.promotion_code ? ` ${order.promotion_code}` : ''}${order.discount_tier ? ` (${order.discount_tier})` : ''}`
                  }
                  value={`−${formatPrice(order.discount_amount)}`}
                />
              )}
              {order.delivery_total > 0 && <Row label="Delivery" value={formatPrice(order.delivery_total)} />}
              {order.deposit_paid > 0 && <Row label="Order total" value={formatPrice(order.total_amount)} />}
              {order.deposit_paid > 0 && <Row label="Deposit paid" value={`−${formatPrice(order.deposit_paid)}`} />}
              <Row label="To collect on delivery" value={formatPrice(order.total_amount - order.deposit_paid)} strong />
            </dl>
            {order.status !== 'cancelled' && (
              <form action={setDeposit} className="flex flex-col gap-1.5">
                <input type="hidden" name="id" value={order.id} />
                <label htmlFor="deposit" className="text-sm font-semibold text-zinc-800">
                  Deposit already paid, £
                </label>
                <div className="flex gap-2">
                  <input
                    id="deposit"
                    name="deposit"
                    inputMode="decimal"
                    defaultValue={order.deposit_paid > 0 ? String(order.deposit_paid) : ''}
                    placeholder="0"
                    className="min-h-11 w-32 rounded-lg border border-zinc-300 px-3 text-[16px] tabular-nums"
                  />
                  <ConfirmSubmit className="min-h-11 rounded-lg bg-white px-4 text-sm font-semibold ring-1 ring-zinc-300">
                    Save deposit
                  </ConfirmSubmit>
                </div>
                <p className="text-xs text-zinc-500">The driver, OrderFlow and the customer see what’s left to pay; Meta and Google count the whole sale. Leave the order’s prices as agreed.</p>
              </form>
            )}
            {order.delivery_total > 0 && (
              <div className="flex items-start gap-2 rounded-lg bg-zinc-50 p-3 text-sm">
                <TruckIcon aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-zinc-500" />
                <ul className="flex flex-col gap-0.5">
                  {order.fee_area > 0 && <li>{order.delivery_area ?? 'Delivery area'} · {formatPrice(order.fee_area)}</li>}
                  {order.fee_upstairs > 0 && <li>Upstairs: {order.delivery_has_lift ? `${floorName(order.delivery_floor)}, lift` : `${floorName(order.delivery_floor)}, no lift`} · {formatPrice(order.fee_upstairs)}</li>}
                  {order.fee_assembly > 0 && <li>Assembly · {formatPrice(order.fee_assembly)}</li>}
                  {order.removal_seats ? <li>Old sofa removal: {order.removal_seats} seats · {formatPrice(order.fee_removal)}</li> : null}
                  {view.extras.some((e) => e.label === 'Delivery (agreed)') && <li>Delivery agreed with the customer</li>}
                </ul>
              </div>
            )}
          </section>

          <section aria-labelledby="history" className={card}>
            <h2 id="history" className="mb-3 font-semibold">
              History and notes
            </h2>
            <ol className="flex flex-col gap-2 text-sm">
              {order.order_events.map((e) => {
                const t = dualTime(e.at)
                return (
                  <li key={e.id} className="flex flex-col border-l-2 border-zinc-200 pl-3">
                    <span className="font-semibold">
                      {EVENT_LABEL[e.kind] ?? e.kind}
                      {e.kind === 'status_changed' && e.from_status && e.to_status && isStatus(e.from_status) && isStatus(e.to_status)
                        ? `: ${STATUS_LABEL[e.from_status]} → ${STATUS_LABEL[e.to_status]}`
                        : ''}
                      {e.actor ? ' (staff)' : e.kind === 'status_changed' ? ' (customer or system)' : ''}
                    </span>
                    {e.note && <span className="text-zinc-700">{e.note}</span>}
                    {t && <span className="text-xs text-zinc-500">{t.uk} UK · {t.pk} PK</span>}
                  </li>
                )
              })}
            </ol>
            <form action={addNote} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input type="hidden" name="id" value={order.id} />
              <label htmlFor="note" className="sr-only">
                Add a note
              </label>
              <input id="note" name="note" maxLength={1000} placeholder="Add a note: what was agreed, a delivery slot…" className="min-h-11 flex-1 rounded-lg border border-zinc-300 px-3 text-[16px]" />
              <ConfirmSubmit className="min-h-11 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white">
                Add note
              </ConfirmSubmit>
            </form>
          </section>

          <section aria-labelledby="source" className={card}>
            <h2 id="source" className="mb-2 font-semibold">
              Where it came from
            </h2>
            <p className="text-sm text-zinc-600">
              {[
                order.utm_source && `Source ${order.utm_source}`,
                order.utm_campaign && `campaign ${order.utm_campaign}`,
                order.fbclid && 'Facebook click',
                order.gclid && 'Google click',
                order.whatsapp_reference && `WhatsApp ${order.whatsapp_reference}`,
                linkedVisit && `website visit ${linkedVisit.reference}`,
              ]
                .filter(Boolean)
                .join(', ') || (manualOrder ? 'Not linked to a website visit yet.' : 'No tracking recorded.')}
              {order.manual_acquisition_source && ` Staff say: ${order.manual_acquisition_source}${order.manual_acquisition_note ? ` (${order.manual_acquisition_note})` : ''}.`}
            </p>
            {linkedVisit && (
              <ul className="mt-3">
                <VisitCard visit={linkedVisit} zone="uk" />
              </ul>
            )}
            {manualOrder &&
              (purchaseGone ? (
                <p className="mt-3 text-sm text-zinc-600">Meta has this order’s Purchase, so its website visit stays as it is.</p>
              ) : (
                <>
                  <LinkVisitForm orderId={order.id} current={linkedVisit?.reference ?? ''} isTest={order.is_test} contactHint={order.customer_email || order.customer_phone} />
                  {!order.whatsapp_reference && <WhatsappFirstContact orderId={order.id} />}
                </>
              ))}
            {!manualOrder && <OwnVisitConfirm orderId={order.id} check={ownCheck} />}
            {audit.length > 0 && (
              <details className="mt-3 text-xs text-zinc-600">
                <summary className="cursor-pointer font-semibold">Source changes ({audit.length})</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {audit.map((a, i) => (
                    <li key={i}>
                      {dualTime(a.at)?.uk} UK · {a.kind.replace('_', ' ')} · {a.method.replaceAll('_', ' ')} ({a.confidence.replaceAll('_', ' ')}){a.reference ? ` · ${a.reference}` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <form action={setAttribution} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input type="hidden" name="id" value={order.id} />
              <label htmlFor="src" className="sr-only">
                Source
              </label>
              <select id="src" name="source" defaultValue={order.manual_acquisition_source ?? ''} className="min-h-11 rounded-lg border border-zinc-300 bg-white px-3 text-[16px]">
                <option value="">Use the tracking</option>
                <option value="meta">Facebook or Instagram</option>
                <option value="google">Google</option>
                <option value="direct">Came straight to us</option>
                <option value="referral">Recommended by someone</option>
                <option value="other">Something else</option>
              </select>
              <label htmlFor="src-note" className="sr-only">
                Note
              </label>
              <input id="src-note" name="note" maxLength={300} defaultValue={order.manual_acquisition_note ?? ''} placeholder="How you know (optional)" className="min-h-11 flex-1 rounded-lg border border-zinc-300 px-3 text-[16px]" />
              <ConfirmSubmit className="min-h-11 rounded-lg bg-white px-4 text-sm font-semibold ring-1 ring-zinc-300">
                Save source
              </ConfirmSubmit>
            </form>
          </section>

          <details className={card}>
            <summary className="cursor-pointer font-semibold">Corrections, test flag and deleting</summary>
            <div className="mt-4 flex flex-col gap-5">
              {ALLOWED_MOVES[status].length > 0 && (
                <form action={changeStatus} className="flex flex-col gap-2">
                  <input type="hidden" name="id" value={order.id} />
                  <label htmlFor="status" className="text-sm font-semibold">
                    Change the status
                  </label>
                  <select id="status" name="status" defaultValue={ALLOWED_MOVES[status][0]} className="min-h-11 rounded-lg border border-zinc-300 bg-white px-3 text-[16px]">
                    {ALLOWED_MOVES[status].map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="reason" className="text-sm font-semibold">
                    Reason (needed when cancelling; the customer sees it)
                  </label>
                  <input id="reason" name="reason" maxLength={300} className="min-h-11 rounded-lg border border-zinc-300 px-3 text-[16px]" />
                  <ConfirmSubmit question="Change this order to “{choice}”?" className="min-h-11 rounded-lg bg-zinc-700 px-4 text-sm font-semibold text-white">
                    Change status
                  </ConfirmSubmit>
                </form>
              )}
              <form action={setTestFlag} className="flex flex-col gap-2">
                <input type="hidden" name="id" value={order.id} />
                <input type="hidden" name="isTest" value={order.is_test ? 'false' : 'true'} />
                <p className="text-sm text-zinc-600">{order.is_test ? 'This is a test order. It never counts in reports or tracking, and reaches OrderFlow only marked TEST.' : 'Mark as a test if this isn’t a real customer order.'}</p>
                {!order.is_test && (
                  <>
                    <label htmlFor="test-reason" className="sr-only">
                      Why it&rsquo;s a test
                    </label>
                    <input id="test-reason" name="reason" placeholder="Why (optional)" className="min-h-11 rounded-lg border border-zinc-300 px-3 text-[16px]" />
                  </>
                )}
                <ConfirmSubmit question={order.is_test ? undefined : 'Mark this as a test order? It stops counting in reports and tracking.'} className="min-h-11 rounded-lg bg-white px-4 text-sm font-semibold ring-1 ring-zinc-300">
                  {order.is_test ? 'Not a test order' : 'Mark as a test order'}
                </ConfirmSubmit>
              </form>
              {order.is_test && (
                <form action={deleteTestOrder} className="flex flex-col gap-2 rounded-lg bg-red-50 p-3 ring-1 ring-red-200">
                  <input type="hidden" name="id" value={order.id} />
                  <label htmlFor="confirm-delete" className="text-sm font-semibold text-red-900">
                    Delete this test order for good. Type DELETE to confirm.
                  </label>
                  <input id="confirm-delete" name="confirm" autoComplete="off" autoCapitalize="characters" className="min-h-11 rounded-lg border border-red-300 bg-white px-3 text-[16px]" />
                  <ConfirmSubmit className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white">
                    Delete test order
                  </ConfirmSubmit>
                </form>
              )}
            </div>
          </details>
        </div>

        <div className="aux">
          <OrderSignals rows={signalRows} now={signalNow} isTest={order.is_test} adsConsent={order.tracking_consent} analytics={analyticsText} />

          <section aria-labelledby="orderflow" className={`${card} flex flex-col gap-2`}>
            <h2 id="orderflow" className="font-semibold">
              OrderFlow
            </h2>
            {pushes.length > 0 ? (
              <ul className="flex flex-col gap-1 text-sm">
                {pushes.map((p) => {
                  const v = pushVerdict(p)
                  return (
                    <li key={p.pushed_at} className={v.tone === 'bad' ? 'text-red-700' : v.tone === 'wait' ? 'text-amber-700' : 'text-zinc-700'}>
                      {dualTime(p.pushed_at)?.uk}: {v.text}
                      {p.manual ? ' (sent by hand)' : ''}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-sm text-zinc-600">
                {order.is_test
                  ? 'Not sent. Test orders go automatically only when “Send test orders too” is on in Settings → OrderFlow.'
                  : 'Not sent yet. Real orders go automatically once OrderFlow is switched on in Settings.'}
              </p>
            )}
            <ActButton
              act={sendToOrderFlow.bind(null, order.id)}
              label={order.is_test ? 'Send to OrderFlow (marked TEST)' : 'Send to OrderFlow now'}
              confirm={order.is_test ? 'This is a test order. Send it to OrderFlow marked TEST? Delete it there afterwards.' : undefined}
            />
          </section>

          <section aria-labelledby="timeline" className={card}>
            <h2 id="timeline" className="mb-3 font-semibold">
              Timeline <span className="font-normal text-zinc-500">(UK · Pakistan)</span>
            </h2>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {timeline.map(([label, at]) => {
                const t = dualTime(at)
                if (!t) return null
                return (
                  <div key={label} className="text-sm">
                    <dt className="font-semibold text-zinc-800">{label}</dt>
                    <dd className="text-zinc-600">
                      {t.uk} UK · {t.pk} PK
                    </dd>
                  </div>
                )
              })}
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}

/** Many customers type the postcode into the address too; it is shown once, in bold. */
function addressWithoutPostcode(address: string, postcode: string): string {
  const tight = postcode.replace(/\s+/g, '')
  if (!tight) return address
  return address.replace(new RegExp(`[,\\s]*${tight.split('').join('\\s*')}\\s*$`, 'i'), '') || address
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? 'text-base font-bold' : ''}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

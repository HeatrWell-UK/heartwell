import { ArrowsCounterClockwiseIcon, PhoneCallIcon, ShieldCheckIcon } from '@phosphor-icons/react/ssr'
import { PROMISES } from '@/config/promises'

const alsoTrue = [
  { Icon: ShieldCheckIcon, text: `${PROMISES.guarantee.label} on the frame and foam` },
  { Icon: ArrowsCounterClockwiseIcon, text: `${PROMISES.returns.label} on ready-made pieces` },
  { Icon: PhoneCallIcon, text: 'A real person checks every order with you' },
]

/**
 * How paying works, as what happens when: no card when you order, no deposit
 * when you confirm, and the full price to the driver in your room. (Until 15
 * November 2026 the first two steps said "£0", which some customers read as
 * the first step of a payment plan.) The last step carries this week's real
 * delivery dates. Run 6: three cards on a cream band; phones swipe through
 * them, desktops show them on the gold thread that draws itself as it scrolls
 * into view (globals.css, .hw-thread-draw).
 */
export function HowPayingWorks({ windowLabel }: { windowLabel: string | null }) {
  const steps = [
    { when: 'Today', pay: 'No card', paid: 'nothing is taken when you order', title: 'Order in two minutes', body: 'Choose your sofa and fabric. No card, no deposit and no account.' },
    {
      when: 'Straight after',
      pay: 'No deposit',
      paid: 'nothing is taken when you confirm',
      title: 'Confirm on WhatsApp',
      body: 'Tap Ask for confirmation: we send back the details we have, you check them and reply to confirm, and we ring to book the delivery day.',
    },
    {
      when: windowLabel ? `Usually ${windowLabel}` : `Usually in ${PROMISES.delivery.timingShort}`,
      pay: 'Full price',
      paid: 'to the driver, in one payment, cash or bank transfer',
      title: 'It’s in your room',
      body: 'Look it over before you pay. If anything’s wrong, show the driver and we’ll put it right. No finance, no instalments.',
    },
  ]

  return (
    <section aria-labelledby="paying" className="mt-12 bg-gold-cream-tint py-9 lg:mt-20 lg:py-16">
      <div className="mx-auto max-w-[1200px] px-4 lg:px-6">
        <div className="flex items-center gap-4 lg:gap-8">
          {/* Run 6 recovery: the hero's gold coin, so this section reads as Heartwell's promise, not small print. */}
          <span
            aria-hidden="true"
            className="bg-gold-sheen flex size-[84px] shrink-0 -rotate-6 flex-col items-center justify-center rounded-full text-center font-display leading-[0.95] text-wine shadow-[0_10px_24px_-10px_rgb(74_13_23/0.6),inset_0_0_0_3px_rgb(255_255_255/0.35)] lg:size-[120px]"
          >
            <span className="font-sans text-[10px] font-semibold lg:text-[12px]">In full</span>
            <span className="text-[17px] lg:text-[24px]">Pay on</span>
            <span className="text-[17px] lg:text-[24px]">delivery</span>
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 id="paying" className="text-[27px] leading-[1.08] lg:text-[44px]">
              Pay when it&rsquo;s in your room, not before
            </h2>
            <p className="text-[15px] leading-snug text-slate lg:text-[17px]">No card details, no deposit, no finance. You see it, then you pay the driver.</p>
          </div>
        </div>
      </div>

      {/* Run 6: three cards. Phones swipe (the next card peeks in); desktops show all three on the gold thread. */}
      <ol className="no-scrollbar mx-auto mt-5 flex max-w-[1200px] snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 lg:mt-12 lg:grid lg:grid-cols-3 lg:gap-6 lg:overflow-visible lg:px-6">
        {steps.map((s, i) => (
          <li key={s.title} className="relative w-[76%] max-w-[20rem] shrink-0 snap-start lg:w-auto lg:max-w-none">
            {i < steps.length - 1 && (
              <span aria-hidden="true" className="hw-thread hw-thread-draw absolute left-14 right-[-1.5rem] top-[27px] hidden h-0.5 lg:block" />
            )}
            <div className="relative flex h-full flex-col rounded-[var(--radius-card)] bg-white p-4 shadow-[0_10px_30px_-20px_rgb(74_13_23/0.45)] ring-1 ring-gold-pale/50 lg:p-7">
              <span className="flex items-center gap-3">
                <span aria-hidden="true" className="bg-gold-sheen flex size-8 shrink-0 items-center justify-center rounded-full font-display text-[17px] text-wine shadow-[0_0_0_4px_white]">
                  {i + 1}
                </span>
                <span className="text-[14px] font-semibold text-velvet">
                  <span className="sr-only">Step {i + 1}, </span>
                  {s.when}
                </span>
              </span>
              <span className="mt-3 font-display text-[28px] leading-none text-velvet lg:mt-5 lg:text-[44px]">{s.pay}</span>
              <span className="mt-1.5 text-[14px] text-slate">{s.paid}</span>
              <span className="mt-3 border-t border-line-soft pt-3 text-[16px] font-semibold leading-snug lg:text-[18px]">{s.title}</span>
              <span className="mt-1 text-[14px] leading-relaxed text-slate lg:text-[15px]">{s.body}</span>
            </div>
          </li>
        ))}
      </ol>

      <ul className="mx-auto mt-6 grid max-w-[1200px] gap-2.5 px-4 lg:mt-12 lg:grid-cols-3 lg:gap-10 lg:px-6">
        {alsoTrue.map(({ Icon, text }) => (
          <li key={text} className="flex items-center gap-3 text-[15px] text-body-dark">
            <Icon aria-hidden="true" size={22} className="shrink-0 text-velvet" />
            {text}
          </li>
        ))}
      </ul>
    </section>
  )
}

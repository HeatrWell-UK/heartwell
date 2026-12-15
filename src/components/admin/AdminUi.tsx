import Link from 'next/link'
import { cn } from '@/lib/cn'

// Run 25: the admin's shared pieces: one page header,
// one panel with a title strip, one metric with a coloured edge, one status pill, one empty state.
// Figures are tabular; colour never carries meaning alone (every pill has words).

export function PageHeader({ title, intro, actions }: { title: string; intro?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-950 lg:text-3xl">{title}</h1>
        {intro && <div className="mt-1 max-w-3xl text-sm leading-relaxed text-zinc-600">{intro}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
    </header>
  )
}

export function Panel({ title, aside, id, children, className, tone = 'plain' }: { title?: string; aside?: React.ReactNode; id?: string; children: React.ReactNode; className?: string; tone?: 'plain' | 'action' }) {
  const headingId = title ? `${id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-heading` : undefined
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('flex flex-col gap-3 rounded-xl border bg-white p-4 shadow-sm lg:p-5', tone === 'action' ? 'border-amber-300 ring-1 ring-amber-200' : 'border-zinc-200', className)}
    >
      {(title || aside) && (
        <div className={cn('-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b px-4 py-2.5 lg:-mx-5 lg:-mt-5 lg:px-5', tone === 'action' ? 'border-amber-200 bg-amber-50' : 'border-zinc-200 bg-zinc-50')}>
          {title && (
            <h2 id={headingId} className={cn('text-xs font-bold uppercase tracking-wider', tone === 'action' ? 'text-amber-900' : 'text-zinc-700')}>
              {title}
            </h2>
          )}
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

const METRIC_TONE = {
  plain: { edge: 'border-l-zinc-800', figure: 'text-zinc-950' },
  ready: { edge: 'border-l-sky-700', figure: 'text-sky-800' },
  action: { edge: 'border-l-amber-500', figure: 'text-amber-800' },
  good: { edge: 'border-l-emerald-700', figure: 'text-emerald-800' },
  bad: { edge: 'border-l-red-700', figure: 'text-red-700' },
} as const
export type MetricTone = keyof typeof METRIC_TONE

export function Metric({ label, value, note, href, tone = 'plain' }: { label: string; value: React.ReactNode; note?: React.ReactNode; href?: string; tone?: MetricTone }) {
  const body = (
    <>
      <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-600">{label}</span>
      <span className={cn('mt-1.5 block text-2xl font-bold tabular-nums lg:text-3xl', METRIC_TONE[tone].figure)}>{value ?? 'Unknown'}</span>
      {note && <span className="mt-1 block text-xs text-zinc-600">{note}</span>}
    </>
  )
  const classes = cn('block min-w-0 rounded-xl border border-l-4 border-zinc-200 bg-white p-4 shadow-sm', METRIC_TONE[tone].edge)
  return href ? (
    <Link href={href} className={cn(classes, 'text-zinc-950 transition hover:border-zinc-400 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900')}>
      {body}
    </Link>
  ) : (
    <div className={classes}>{body}</div>
  )
}

export function Metrics({ children, cols = 4 }: { children: React.ReactNode; cols?: 4 | 5 }) {
  return <div className={cn('grid grid-cols-2 gap-3 lg:gap-4', cols === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>{children}</div>
}

const PILL_TONE = {
  good: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  ready: 'bg-sky-50 text-sky-900 ring-sky-200',
  action: 'bg-amber-50 text-amber-900 ring-amber-300',
  bad: 'bg-red-50 text-red-800 ring-red-200',
  quiet: 'bg-zinc-100 text-zinc-700 ring-zinc-200',
} as const
export type PillTone = keyof typeof PILL_TONE

export function Pill({ tone = 'quiet', children, className }: { tone?: PillTone; children: React.ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1', PILL_TONE[tone], className)}>{children}</span>
}

export function EmptyState({ title, body }: { title: string; body?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-zinc-300 bg-white px-4 py-10 text-center">
      <p className="font-semibold text-zinc-900">{title}</p>
      {body && <p className="max-w-md text-sm text-zinc-600">{body}</p>}
    </div>
  )
}

/** Segmented filter chips that are links (work without JavaScript, keep the URL shareable). */
export function Chips({ label, items }: { label: string; items: { href: string; text: string; count?: number; on: boolean }[] }) {
  return (
    <nav aria-label={label} className="no-scrollbar -mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
      <ul className="flex gap-1.5 lg:flex-wrap">
        {items.map((i) => (
          <li key={i.href} className="shrink-0">
            <Link
              href={i.href}
              aria-current={i.on ? 'page' : undefined}
              className={cn(
                'flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold',
                i.on ? 'bg-zinc-900 text-white hover:text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:text-zinc-950 hover:ring-zinc-300',
              )}
            >
              {i.text}
              {i.count !== undefined && <span className={cn('rounded-full px-1.5 text-xs tabular-nums', i.on ? 'bg-white/15' : 'bg-zinc-100 text-zinc-600')}>{i.count}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

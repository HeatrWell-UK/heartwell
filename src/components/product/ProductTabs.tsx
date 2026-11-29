'use client'

// The product page's details as four tabs (Run 6, after Loaf): Overview,
// Dimensions, Materials and care, Delivery and returns. A real tab list: the
// arrow keys, Home and End move between tabs; every panel stays in the page
// (inactive ones are hidden), so nothing is lost for search or "find in page".
// A link to #dimensions (and the others) opens its tab.

import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface ProductTab {
  id: string
  label: string
  content: ReactNode
}

export function ProductTabs({ tabs, label }: { tabs: ProductTab[]; label: string }) {
  const [active, setActive] = useState(0)

  useEffect(() => {
    const open = () => {
      const i = tabs.findIndex((t) => `#${t.id}` === window.location.hash)
      if (i >= 0) setActive(i)
    }
    open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [tabs])

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (n === null) return
    e.preventDefault()
    const next = (n + tabs.length) % tabs.length
    setActive(next)
    document.getElementById(`tab-${tabs[next]!.id}`)?.focus()
  }

  return (
    <div className="flex flex-col">
      <div role="tablist" aria-label={label} className="no-scrollbar -mx-4 flex gap-6 overflow-x-auto border-b border-line px-4 lg:mx-0 lg:gap-8 lg:px-0">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-controls={t.id}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              '-mb-px flex min-h-12 shrink-0 items-center border-b-2 text-[16px] font-semibold transition-colors',
              i === active ? 'border-velvet text-ink' : 'border-transparent text-slate hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.id} id={t.id} role="tabpanel" aria-labelledby={`tab-${t.id}`} tabIndex={0} hidden={i !== active} className="scroll-mt-24 pt-6 outline-none lg:pt-8">
          {t.content}
        </div>
      ))}
    </div>
  )
}

// What makes the shared admin this shop's: its name, colours (admin-brand.css)
// and its own list of pages, read from lib/admin/nav.ts so the sidebar, phone
// tabs, More page and search all come from one list.
import { activeHref, activePhoneTab, ADMIN_GROUPS, ALL_NAV_ITEMS, PHONE_TABS } from '@/lib/admin/nav'
import type { IconName } from './icons'

export interface Page { href: string; label: string; note: string; icon: IconName; words?: string; urgent?: boolean }

export const BRAND = { key: 'hw', name: 'Heartwell', mark: 'H', shopHref: '/' }

export const GROUPS: { label: string; items: Page[] }[] = ADMIN_GROUPS.map((g) => ({ label: g.label, items: g.items.map((i) => ({ ...i, urgent: i.icon === 'orders' || i.icon === 'tasks' })) }))
export const TABS: { href: string; label: string; icon: IconName }[] = PHONE_TABS.map((t) => ({ href: t.href, label: t.label, icon: t.icon }))

/** Jobs that are a filter or a form rather than a page of their own. */
const JOBS: Page[] = [
  { href: '/admin/orders/new', label: 'Take a WhatsApp or phone order', note: 'Add an order for a customer', icon: 'plus', words: 'new order manual assisted create' },
  { href: '/admin/orders?filter=verify', label: 'Orders to verify', note: 'Confirmed, waiting for a staff check', icon: 'orders', words: 'verify deadline check' },
  { href: '/admin/orders?filter=hold', label: 'Orders on hold', note: 'Paused, to rebook', icon: 'orders', words: 'held paused' },
  { href: '/admin/orders?filter=deposits', label: 'Orders with a deposit', note: 'What has been paid and what is left', icon: 'orders', words: 'deposit balance money paid' },
  { href: '/admin/orders?filter=unscheduled', label: 'Orders with no delivery day', note: 'Confirmed, still to book in', icon: 'orders', words: 'delivery schedule follow up date' },
  { href: '/admin/catalogue/new', label: 'Add a product', note: 'New sofa or bed', icon: 'plus', words: 'create product' },
  { href: '/admin/leads?tab=samples', label: 'Fabric samples to post', note: 'Requests waiting', icon: 'leads', words: 'swatch sample post' },
  { href: '/admin/journeys/explorer', label: 'Event explorer', note: 'Every recorded step, with a CSV export', icon: 'journeys', words: 'events technical export' },
]
export const ALL_PAGES: Page[] = [...GROUPS.flatMap((g) => g.items), ...JOBS]

export function currentPage(pathname: string): Page | null {
  if (pathname === '/admin/more') return { href: '/admin/more', label: 'More', note: '', icon: 'more' }
  const href = activeHref(pathname)
  return ALL_NAV_ITEMS.find((i) => i.href === href) ?? null
}
export const currentTab = (pathname: string): string | null => activePhoneTab(pathname)

// The admin's navigation in one place (Run 4): the desktop sidebar's groups,
// the phone tab bar and the More page all read this list, so every page
// appears exactly once and the selected item is the same everywhere. Pure.

import type { IconName } from '@/components/admin/kit/icons'

export type NavIconName = IconName

export interface NavItem {
  href: string
  label: string
  /** One line on the More page. */
  note: string
  icon: NavIconName
  /** Other words someone might type to find it. */
  words?: string
}

export interface NavGroup {
  key: string
  label: string
  items: NavItem[]
}

export const ADMIN_GROUPS: NavGroup[] = [
  {
    key: 'daily',
    label: 'Daily work',
    items: [
      { href: '/admin', label: 'Home', note: 'What needs doing, and today’s figures', icon: 'home', words: 'today overview dashboard' },
      { href: '/admin/workstation', label: 'Workstation', note: 'Every open job, grouped and filterable', icon: 'tasks', words: 'tasks to do today queue deadline verify' },
      { href: '/admin/orders', label: 'Orders', note: 'Every order, with search, filters and a CSV', icon: 'orders', words: 'sales customers delivery export' },
      { href: '/admin/leads', label: 'Leads', note: 'WhatsApp, samples, basket reminders and messages', icon: 'leads', words: 'enquiries whatsapp swatches messages reminders' },
      { href: '/admin/source-review', label: 'Source review', note: 'Orders with no known source', icon: 'source', words: 'advert attribution where from' },
    ],
  },
  {
    key: 'insights',
    label: 'Website & business',
    items: [
      { href: '/admin/website', label: 'Website', note: 'Visits, baskets, WhatsApp and orders', icon: 'website', words: 'traffic analytics visitors' },
      { href: '/admin/business', label: 'Business', note: 'Orders and value by status and source', icon: 'business', words: 'revenue sales report' },
      { href: '/admin/journeys', label: 'Journeys', note: 'Where visits go, and where they stop', icon: 'journeys', words: 'funnel checkout drop off events' },
    ],
  },
  {
    key: 'marketing',
    label: 'Marketing',
    items: [
      { href: '/admin/meta', label: 'Conversions', note: 'Purchases and deliveries ready to send, and why others wait', icon: 'conversions', words: 'meta facebook purchase delivered send signals' },
      { href: '/admin/google', label: 'Google', note: 'GA4 purchases, Google clicks and what is held', icon: 'google', words: 'ga4 analytics google ads' },
      { href: '/admin/tracking', label: 'Tracking', note: 'Tracking mode, staff devices and tests', icon: 'explore', words: 'pixel mode test live ga4 meta' },
      { href: '/admin/ad-links', label: 'Advertising links', note: 'The catalogue feed and a link for every ad', icon: 'links', words: 'advertising utm feed' },
    ],
  },
  {
    key: 'shop',
    label: 'Shop',
    items: [
      { href: '/admin/catalogue', label: 'Products', note: 'Prices, photos, sizes and colours', icon: 'products', words: 'catalogue inventory sofas prices' },
      { href: '/admin/catalogue/structure', label: 'Categories & fabrics', note: 'Types, categories, ranges and the fabric library', icon: 'layers', words: 'ranges materials colours swatches menus collections' },
      { href: '/admin/reviews', label: 'Reviews', note: 'Waiting for approval, and on the site', icon: 'reviews', words: 'feedback stars' },
      { href: '/admin/videos', label: 'Videos', note: 'On the site and product pages', icon: 'videos', words: 'media film' },
    ],
  },
  {
    key: 'system',
    label: 'System',
    items: [
      { href: '/admin/status', label: 'Status', note: 'Is everything working?', icon: 'status', words: 'health email jobs errors' },
      { href: '/admin/settings', label: 'Settings', note: 'Delivery, offers, season and samples', icon: 'settings', words: 'discount areas' },
    ],
  },
]

export const ALL_NAV_ITEMS: NavItem[] = ADMIN_GROUPS.flatMap((g) => g.items)

/** Phones: five tabs; everything else is on More. */
export const PHONE_TABS: NavItem[] = [
  ALL_NAV_ITEMS.find((i) => i.href === '/admin')!,
  ALL_NAV_ITEMS.find((i) => i.href === '/admin/orders')!,
  ALL_NAV_ITEMS.find((i) => i.href === '/admin/leads')!,
  { ...ALL_NAV_ITEMS.find((i) => i.href === '/admin/catalogue')!, label: 'Catalogue' },
  { href: '/admin/more', label: 'More', note: '', icon: 'more' },
]

/** The More page lists every group except the pages already on the tab bar. */
export const MORE_GROUPS: NavGroup[] = ADMIN_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !PHONE_TABS.some((t) => t.href === i.href)) })).filter((g) => g.items.length > 0)

/** The item a path belongs to: the longest matching href (so /admin/orders/x selects Orders, /admin selects only Home). */
export function activeHref(pathname: string): string | null {
  let best: string | null = null
  for (const { href } of ALL_NAV_ITEMS) {
    const hit = href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`)
    if (hit && (!best || href.length > best.length)) best = href
  }
  return best
}

/** On phones, the tab that is selected: its own tab, or More for everything else. */
export function activePhoneTab(pathname: string): string {
  const href = activeHref(pathname)
  // Categories and fabrics are part of the catalogue, so its tab stays lit.
  if (href?.startsWith('/admin/catalogue')) return '/admin/catalogue'
  if (href && PHONE_TABS.some((t) => t.href === href)) return href
  return '/admin/more'
}

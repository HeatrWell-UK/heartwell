import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderInput } from '@/lib/checkout/order'

// Run 28: one press of "Place order" makes one order, however often it is sent.
const store = new Map<string, string>()
const sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}
/** The module as a freshly loaded page sees it. */
async function page() {
  vi.resetModules()
  return import('@/lib/checkout/submission-key')
}

describe('the key an order is sent with', () => {
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', { sessionStorage })
  })

  it('stays the same for the same order, through a refresh', async () => {
    const order = [{ items: ['v1'] }, 'Ann Example', 849]
    const first = (await page()).submissionKey(order)
    expect(first).toMatch(/^[0-9a-f-]{36}$/)
    expect((await page()).submissionKey(order)).toBe(first)
  })

  it('is new once anything in the order changes, or the order is confirmed', async () => {
    const { submissionKey, clearSubmissionKey } = await page()
    const first = submissionKey(['a', 849])
    expect(submissionKey(['a', 899])).not.toBe(first)
    const again = submissionKey(['a', 849])
    clearSubmissionKey()
    expect(submissionKey(['a', 849])).not.toBe(again)
  })

  it('stores nothing the customer typed', async () => {
    ;(await page()).submissionKey(['Ann Example', '07700 900123', 'LS6 2AB'])
    expect([...store.values()].join()).not.toMatch(/Ann|07700|BB6/)
  })
})

describe('the server side of it', () => {
  it('takes a key, does without one, and refuses a made-up one', () => {
    const shape = OrderInput.shape.submissionKey
    expect(shape.safeParse('11111111-1111-4111-8111-111111111111').success).toBe(true)
    expect(shape.safeParse(undefined).success).toBe(true)
    expect(shape.safeParse(null).success).toBe(true)
    expect(shape.safeParse('again').success).toBe(false)
  })

  it('answers a repeated send before any email, attribution or reminder work', () => {
    const action = readFileSync('src/app/(shop)/checkout/actions.ts', 'utf8')
    const stop = action.indexOf('if (placed.replayed)')
    expect(stop).toBeGreaterThan(0)
    for (const later of ["rpc('enrich_order_attribution'", 'sendOrderPlacedEmails(placed.id)', "from('basket_reminder_leads')"]) {
      expect(action.indexOf(later)).toBeGreaterThan(stop)
    }
  })

  it('keeps the database function for the server only', () => {
    const sql = readFileSync('supabase/migrations/20261231160000_run28_order_submissions.sql', 'utf8')
    expect(sql).toContain('revoke all on function public.place_order_once(uuid, jsonb) from public, anon, authenticated;')
    expect(sql).toContain('grant execute on function public.place_order_once(uuid, jsonb) to service_role;')
    expect(sql).toContain('alter table private.order_submissions enable row level security;')
  })
})

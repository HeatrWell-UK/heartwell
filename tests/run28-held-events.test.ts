// Run 28: a visitor from an ad sees the sofa first and answers the cookie card second. That first
// product view waits for the answer, then goes out once with one ID, or not at all. Stubs only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Call = unknown[]
let cookie = ''
let posts: { url: string; body: { name?: string; eventId?: string; path?: string } }[] = []
let pixel: Call[] = []
let ga: Call[] = []
let win: Record<string, unknown> & { location: { pathname: string; search: string; hostname: string; protocol: string } }

const store = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}
const answer = (marketing: 0 | 1, analytics: 0 | 1) => { cookie = `hw-consent=2.m${marketing}a${analytics}.${Math.floor(Date.now() / 1000)}` }
const tagsLoaded = () => { win.__hwTracking = { pixel: true, gtag: true }; win.fbq = (...a: Call) => pixel.push(a); win.gtag = (...a: Call) => ga.push(a) }
const copies = () => posts.filter((p) => p.url === '/api/track')

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ now: new Date('2026-12-31T10:00:00Z') })
  cookie = ''; posts = []; pixel = []; ga = []
  win = Object.assign(new EventTarget(), { location: { pathname: '/products/oakland', search: '', hostname: 'heartwellsofa.co.uk', protocol: 'https:' }, localStorage: store(), sessionStorage: store() }) as never
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', { get cookie() { return cookie }, set cookie(_: string) {} })
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => { posts.push({ url, body: JSON.parse(init.body) }); return { ok: true } })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('events before the cookie answer', () => {
  const view = { contentIds: ['v1'], contentName: 'Oakland', value: 649 }

  it('sends nothing until the visitor answers, then one of each copy with the same ID', async () => {
    const { track, flushHeldEvents } = await import('@/lib/tracking/browser')
    const id = track('ViewContent', view)
    flushHeldEvents()
    expect([copies().length, pixel.length, ga.length]).toEqual([0, 0, 0])
    answer(1, 1); tagsLoaded(); flushHeldEvents(); flushHeldEvents()
    expect(copies().map((c) => c.body.eventId)).toEqual([id])
    expect(pixel).toHaveLength(1)
    expect(pixel[0]![3]).toEqual({ eventID: id })
    expect(ga.map((c) => c[1])).toEqual(['view_item'])
  })

  it('is emptied by a no, and a later yes does not bring it back', async () => {
    const { track, flushHeldEvents } = await import('@/lib/tracking/browser')
    track('ViewContent', view)
    answer(0, 0); tagsLoaded(); flushHeldEvents()
    answer(1, 1); flushHeldEvents()
    expect([copies().length, pixel.length, ga.length]).toEqual([0, 0, 0])
  })

  it('respects a split answer: analytics yes, advertising no', async () => {
    const { track, flushHeldEvents } = await import('@/lib/tracking/browser')
    track('ViewContent', view)
    answer(0, 1); tagsLoaded(); flushHeldEvents()
    expect([copies().length, pixel.length, ga.length]).toEqual([0, 0, 1])
  })

  it('does not report an old view as new', async () => {
    const { track, flushHeldEvents } = await import('@/lib/tracking/browser')
    track('ViewContent', view)
    vi.advanceTimersByTime(31_000)
    answer(1, 1); tagsLoaded(); flushHeldEvents()
    expect([copies().length, pixel.length, ga.length]).toEqual([0, 0, 0])
  })

  it('waits for a tag that is still loading: the server copy goes at once, the page copy after, same ID', async () => {
    const { track, flushHeldEvents } = await import('@/lib/tracking/browser')
    answer(1, 1)
    const id = track('InitiateCheckout', { value: 649 })
    expect(copies().map((c) => c.body.eventId)).toEqual([id])
    expect(pixel).toHaveLength(0)
    tagsLoaded(); flushHeldEvents()
    expect(copies()).toHaveLength(1)
    expect(pixel[0]![3]).toEqual({ eventID: id })
  })

  it('counts nothing for a test visit or a staff device', async () => {
    const { track, flushHeldEvents } = await import('@/lib/tracking/browser')
    win.location.search = '?qa=1'
    answer(1, 1); tagsLoaded(); track('ViewContent', view); flushHeldEvents()
    win.location.search = ''; win.sessionStorage = store(); cookie += '; hw-staff=1'
    track('ViewContent', view); flushHeldEvents()
    expect([copies().length, pixel.length, ga.length]).toEqual([0, 0, 0])
  })
})

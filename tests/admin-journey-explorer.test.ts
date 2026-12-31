import { describe, expect, it } from 'vitest'
import { eventGroups, eventsCsv, explorerFilter, filterEvents, groupEvents, justAfter, stageOf, type EventRow } from '@/lib/admin/journey-explorer'
import { JOURNEY_EVENTS } from '@/lib/journey/taxonomy'

const row = (over: Partial<EventRow>): EventRow => ({
  created_at: '2026-12-30T10:00:00.123456+00:00', session_key: 'aaaa1111', event: 'page_view', page_type: 'home', page_path: '/', step: null, outcome: null, error_code: null,
  field_category: null, cta_position: null, option_code: null, scroll_percent: null, device: 'mobile', source: 'meta', product: null, ...over,
})

describe('event explorer', () => {
  it('puts every event the shop records in a stage', () => {
    for (const e of JOURNEY_EVENTS) expect(['browsing', 'options', 'basket', 'checkout', 'enquiry', 'order']).toContain(stageOf(e))
    expect(stageOf('postcode_check')).toBe('checkout')
    expect(stageOf('whatsapp_click')).toBe('enquiry')
    expect(stageOf('place_order')).toBe('order')
  })

  it('accepts only filters the shop records', () => {
    expect(explorerFilter({ event: 'basket_add', page: 'product', stage: 'basket', session: 'aaaa1111' })).toEqual({ event: 'basket_add', pageType: 'product', stage: 'basket', session: 'aaaa1111' })
    expect(explorerFilter({ event: "x'; drop", page: 'nope', stage: 'all', session: '<b>' })).toEqual({ event: null, pageType: null, stage: null, session: null })
  })

  it('filters by stage, visit, device and source together', () => {
    const rows = [row({}), row({ event: 'basket_add' }), row({ event: 'basket_add', device: 'desktop' }), row({ event: 'basket_add', session_key: 'bbbb2222', source: 'google' })]
    expect(filterEvents(rows, explorerFilter({ stage: 'basket' }), 'mobile', null)).toHaveLength(2)
    expect(filterEvents(rows, explorerFilter({ session: 'bbbb2222' }), null, 'google')).toHaveLength(1)
  })

  it('counts events and distinct visits, busiest first', () => {
    const rows = [row({ event: 'basket_add' }), row({ event: 'basket_add' }), row({ event: 'page_view', session_key: 'bbbb2222' })]
    expect(groupEvents(rows, (r) => r.event)).toEqual([{ label: 'basket_add', events: 2, visits: 1 }, { label: 'page_view', events: 1, visits: 1 }])
    expect(eventGroups([row({ event: 'validation_error', field_category: 'postcode', error_code: 'missing' })]).find((g) => g.title === 'Fields that failed a check')!.buckets[0]!.label).toBe('postcode · missing')
  })

  it('steps one microsecond past a shared timestamp, so a saved batch is never cut in half', () => {
    expect(justAfter('2026-12-30T10:00:00.123456+00:00')).toBe('2026-12-30T10:00:00.123457+00:00')
    expect(justAfter('2026-12-30T10:00:00+00')).toBe('2026-12-30T10:00:00.000001+00:00')
    expect(Date.parse(justAfter('2026-12-30T10:00:00.999999+00:00'))).toBe(Date.parse('2026-12-30T10:00:01Z'))
  })

  it('writes a CSV a spreadsheet can’t run as a formula', () => {
    const csv = eventsCsv([row({ page_path: '=HYPERLINK("x")' })])
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv.split('\r\n')).toHaveLength(2)
  })
})

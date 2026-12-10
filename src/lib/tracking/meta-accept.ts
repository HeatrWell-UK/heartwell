// Run 19B: Meta's Conversions API can answer 200 without taking an event.
// An event counts as accepted only when the reply's events_received covers
// every event sent.

export function metaAccepted(body: unknown, sent: number): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const n = (body as { events_received?: unknown }).events_received
  return typeof n === 'number' && n >= sent && sent > 0
}

// Run 19D (owner): the season's offer sheet opens only when the visitor asks for
// it, as on the sister site's product pages. Any offer surface calls this.
export const OFFER_SHEET_EVENT = 'hw:offer-open'

export function openOfferSheet() {
  window.dispatchEvent(new Event(OFFER_SHEET_EVENT))
}

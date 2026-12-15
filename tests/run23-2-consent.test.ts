import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('Run 23.2: two-button cookie question; checkout never asks again', () => {
  const banner = src('src/components/tracking/ConsentBanner.tsx')
  const checkout = src('src/app/(shop)/checkout/CheckoutForm.tsx')

  it('the card and the bar offer Essential only and Accept all, with Cookie settings as a small link', () => {
    expect(banner).not.toMatch(/Choose what to allow/)
    expect(banner.match(/>\s*Cookie settings\s*</g)?.length).toBe(2)
    // Both answers use the same button style in the card, the bar and the settings sheet.
    expect(banner.match(/saveConsent\(ESSENTIAL_ONLY\)\} className=\{buttonClasses\(\{ variant: 'secondary'/g)?.length).toBe(2)
    expect(banner.match(/saveConsent\(ACCEPT_ALL\)\} className=\{buttonClasses\(\{ variant: 'secondary'/g)?.length).toBe(2)
    // Granular choices are still there.
    expect(banner).toMatch(/Save my choices/)
  })

  it('checkout has no Meta tick-box and never writes consent', () => {
    expect(checkout).not.toMatch(/tell Meta/)
    expect(checkout).not.toMatch(/\badConsent\b/)
    expect(checkout).not.toMatch(/saveConsent/)
    expect(checkout).not.toMatch(/captureTouch/)
    // The order still carries the existing choice's attribution only through the consent-gated helpers.
    expect(checkout).toMatch(/touchForOrder\(\)/)
  })
})

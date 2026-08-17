import { describe, it, expect } from 'vitest'
import { resolveAfterOnboarding } from '~/lib/onboardingNext'
import type { ClientMe } from '~/types/api/client'

const onboarded = (over: Partial<ClientMe> = {}): ClientMe => ({
  clientGlobalId: '9f1c',
  firstName: 'Ali',
  lastName: 'Valiyev',
  phoneNumber: null,
  phoneVerified: false,
  language: 'ru',
  termsAccepted: true,
  onboardingComplete: true,
  ...over,
})

describe('resolveAfterOnboarding', () => {
  it('returns to the shop the client arrived from', () => {
    expect(resolveAfterOnboarding(onboarded(), 'abc-123')).toBe('/shop/abc-123')
  })

  it('falls back to the bookings list without a shop', () => {
    // A client who opened the bot directly rather than through a shop deep
    // link has no shop to return to, so they land on the app's home screen —
    // the same place a cold start sends them. /join is one tap away from there
    // via the header's "new booking" button.
    expect(resolveAfterOnboarding(onboarded(), null)).toBe('/appointments')
  })

  it('does not skip a gate that still applies to the destination', () => {
    // The destination is re-resolved rather than trusted. Today no shop card
    // is gated, so this is guarding the seam the booking flow will use when
    // it starts returning booking routes from here.
    expect(resolveAfterOnboarding(onboarded({ phoneVerified: true }), 'abc-123')).toBe('/shop/abc-123')
  })

  it('returns to the booking the client was blocked from', () => {
    // The middleware forwards the booking route as `redirect`; onboarding must
    // continue it, not drop the client back on the shop's picker.
    expect(resolveAfterOnboarding(onboarded(), 'abc-123', '/shop/abc-123/book')).toBe(
      '/shop/abc-123/book',
    )
  })

  it('does NOT re-gate the redirect — the middleware carries the phone gate forward', () => {
    // Returning it as-is is deliberate: gating here would resolve to
    // '/verify-phone' without the redirect query, stranding the client on
    // appointments instead of the summary. The onboarding middleware re-applies
    // the phone gate on arrival and preserves the redirect.
    expect(resolveAfterOnboarding(onboarded({ phoneVerified: false }), 'abc-123', '/shop/abc-123/book')).toBe(
      '/shop/abc-123/book',
    )
  })

  it('ignores a cross-origin or scheme-relative redirect', () => {
    expect(resolveAfterOnboarding(onboarded(), 'abc-123', '//evil.com')).toBe('/shop/abc-123')
    expect(resolveAfterOnboarding(onboarded(), 'abc-123', 'https://evil.com')).toBe('/shop/abc-123')
  })
})

import { describe, it, expect } from 'vitest'
import { resolveClientStage, isBookingRoute } from '~/lib/clientStage'
import type { ClientMe } from '~/types/api/client'

const base: ClientMe = {
  clientGlobalId: '9f1c',
  firstName: 'Ali',
  lastName: null,
  phoneNumber: null,
  phoneVerified: false,
  language: 'ru',
  termsAccepted: false,
  onboardingComplete: false,
}

const complete = (over: Partial<ClientMe> = {}): ClientMe => ({
  ...base,
  termsAccepted: true,
  onboardingComplete: true,
  ...over,
})

describe('isBookingRoute', () => {
  it('matches the booking confirmation step', () => {
    expect(isBookingRoute('/shop/abc-123/book')).toBe(true)
    expect(isBookingRoute('/shop/abc-123/book/')).toBe(true)
  })

  it('does not match the shop browse view', () => {
    expect(isBookingRoute('/shop/abc-123')).toBe(false)
  })

  it('does not match unrelated routes', () => {
    expect(isBookingRoute('/appointments')).toBe(false)
    expect(isBookingRoute('/')).toBe(false)
  })
})

describe('resolveClientStage', () => {
  it('sends an unknown client back to the splash', () => {
    expect(resolveClientStage(null, '/appointments')).toBe('/')
  })

  it('lets an unonboarded client browse before asking who they are', () => {
    // Onboarding used to gate every route, so a client was asked for their
    // name before they had seen a service or a price. The name only matters
    // at the moment it reaches the master, which is booking.
    expect(resolveClientStage(base, '/appointments')).toBeNull()
    expect(resolveClientStage(base, '/join')).toBeNull()
    expect(resolveClientStage(base, '/shop/abc')).toBeNull()
  })

  it('gates the booking step behind onboarding', () => {
    expect(resolveClientStage(base, '/shop/abc/book')).toBe('/onboarding')
  })

  it('settles identity before asking for a phone number', () => {
    // Both gates are open for `base`. Onboarding wins, so the verification
    // screen is never shown to someone we cannot yet name.
    expect(resolveClientStage(base, '/shop/abc/book')).toBe('/onboarding')
    expect(resolveClientStage(complete(), '/shop/abc/book')).toBe('/verify-phone')
  })

  it('does not redirect a client already on the wizard', () => {
    expect(resolveClientStage(base, '/onboarding')).toBeNull()
  })

  it('gates the booking step behind phone verification', () => {
    expect(resolveClientStage(complete(), '/shop/abc/book')).toBe('/verify-phone')
  })

  it('lets an unverified client browse the shop', () => {
    // Asking for a phone number before the user has seen what they are
    // booking is the wrong order, and the backend serves the shop card
    // regardless of verification state.
    expect(resolveClientStage(complete(), '/shop/abc')).toBeNull()
  })

  it('does not redirect a client already on the verification page', () => {
    expect(resolveClientStage(complete(), '/verify-phone')).toBeNull()
  })

  it('allows a fully set up client through to booking', () => {
    expect(resolveClientStage(complete({ phoneVerified: true }), '/shop/abc/book')).toBeNull()
  })

  it('allows a completed client to revisit the wizard to edit their name', () => {
    expect(resolveClientStage(complete(), '/onboarding')).toBeNull()
  })
})

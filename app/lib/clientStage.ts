import type { ClientMe } from '~/types/api/client'

/** Reachable without a Telegram session. */
export const PUBLIC_PATHS = ['/', '/terms', '/privacy', '/auth-error'] as const

const BOOKING_ROUTE = /^\/shop\/[^/]+\/book\/?$/

/**
 * Only the booking confirmation step needs a set-up client. Browsing a shop
 * does not — the backend serves the shop card regardless.
 */
export function isBookingRoute(path: string): boolean {
  return BOOKING_ROUTE.test(path)
}

/**
 * Where a client must go before `targetPath` is allowed, or null to proceed.
 * Pure so the policy can be tested without a router.
 */
export function resolveClientStage(me: ClientMe | null, targetPath: string): string | null {
  if (!me) return targetPath === '/' ? null : '/'

  // Both gates are booking-scoped. Onboarding used to gate every route, which
  // asked a client for their name before they had seen a service or a price.
  // The name and the phone number are what reach the master, so they are
  // collected at the moment a booking is actually made — not on arrival.
  //
  // No self-allow check is needed for '/onboarding' or '/verify-phone': being
  // outside isBookingRoute, they fall through to null for every caller, which
  // is also what lets a completed client revisit the wizard to fix their name.
  if (isBookingRoute(targetPath)) {
    if (!me.onboardingComplete) return '/onboarding'
    if (!me.phoneVerified) return '/verify-phone'
  }

  return null
}

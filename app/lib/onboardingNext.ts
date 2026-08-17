import { resolveClientStage } from '~/lib/clientStage'
import type { ClientMe } from '~/types/api/client'

/**
 * Where a client goes once onboarding succeeds.
 *
 * The wizard has to move the user itself. resolveClientStage returns null for
 * '/onboarding' whether or not onboarding is complete — there is a test
 * asserting the completed case is allowed — so nothing else will navigate,
 * and a page that only flips state strands the user on the wizard.
 *
 * `redirect` is the route the middleware blocked to send the client here — the
 * booking they were in the middle of. It is returned as-is, NOT re-gated:
 * finishing onboarding leaves the phone still unverified, and the onboarding
 * middleware re-applies that gate on arrival, carrying the redirect forward so
 * verification lands the client on the summary rather than back on the picker.
 * Gating it here would strip that query and strand them. Same-origin absolute
 * paths only — never `//evil.com`, never a scheme.
 *
 * Without a redirect (a completed client revisiting to fix a name) it falls
 * back to the shop card, or the bookings list when there is no shop — the same
 * home screen a cold start resolves to, so the two paths cannot disagree about
 * where "no particular destination" means. That destination is still
 * re-resolved so onboarding cannot become a way past a gate the shop card
 * itself might one day carry.
 *
 * `shopExternalId` comes from the login response's HMAC-verified startParam,
 * never from initDataUnsafe.
 */
export function resolveAfterOnboarding(
  me: ClientMe,
  shopExternalId: string | null,
  redirect?: string | null,
): string {
  if (redirect && /^\/(?!\/)/.test(redirect)) return redirect

  const destination = shopExternalId ? `/shop/${shopExternalId}` : '/appointments'
  return resolveClientStage(me, destination) ?? destination
}

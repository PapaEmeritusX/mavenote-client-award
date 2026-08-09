import { resolveClientStage } from '~/lib/clientStage'
import { useClientStore } from '~/stores/client'
import { useClientMeApi } from '~/composables/client/useClientMeApi'
import { useAuthStore } from '~/stores/auth'

/**
 * Named middleware. Add `definePageMeta({ middleware: 'onboarding' })` to any
 * page that requires a set-up client.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const client = useClientStore()
  const auth = useAuthStore()

  // A hard load or reload starts with an empty store — nothing has fetched
  // `me` yet on this navigation. Without this, resolveClientStage sees
  // `me == null` and this middleware used to bounce straight to `/` without
  // carrying `to.fullPath`; the splash there recomputes its own destination
  // from scratch, so a direct hit on e.g. `/appointments` landed on `/join`
  // instead. ensureMe() is single-flight/TTL and time-boxed (see
  // meCache.ts / useClientMeApi.ts), so this costs nothing extra when the
  // splash already resolved `me` moments ago, and never hangs first paint on
  // a slow backend.
  if (!client.me) {
    const { ensureMe } = useClientMeApi()
    await ensureMe()
  }

  // `me` is still null after the fetch above AND auth has genuinely failed
  // (a real 401/5xx chain ran to completion, not just "hasn't attempted
  // yet" or "timed out"). withReauthRetry's onAuthFailure already cleared
  // the session by this point (see stores/auth.ts's handleAuthError) but,
  // reached from here, could not itself navigate — navigateTo() called from
  // inside middleware only takes effect when `return`ed directly from the
  // middleware function. Send the user to the splash for a retryable error,
  // keeping `to.fullPath` so a successful retry can still land where they
  // meant to go (see index.vue's resolve()).
  if (!client.me && auth.hasAttemptedAuth && !auth.isAuthenticated) {
    return navigateTo('/?redirect=' + encodeURIComponent(to.fullPath), { replace: true })
  }

  const redirect = resolveClientStage(client.me, to.path)

  // Only genuine stage gates (onboarding incomplete, phone unverified)
  // redirect from here. A still-null `me` that isn't a genuine auth failure
  // (e.g. ensureMe() timed out) is NOT bounced anywhere — that was the
  // fullPath-losing redirect this fix removes. auth.global.ts owns the
  // unauthenticated case; an authenticated-but-null `me` is left to the
  // page/splash to resolve.
  if (client.me && redirect && redirect !== to.path) {
    // Carry where they were headed, so clearing the gate returns them to the
    // booking they were in the middle of rather than to a landing page. The
    // gate screens read it and each validates it as a same-origin path.
    return navigateTo(
      { path: redirect, query: { redirect: to.fullPath } },
      { replace: true },
    )
  }
})

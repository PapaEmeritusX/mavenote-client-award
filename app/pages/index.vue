<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { useClientStore } from '~/stores/client'
import { useClientMeApi } from '~/composables/client/useClientMeApi'
import { useAppLocale } from '~/composables/useAppLocale'
import { resolveClientStage } from '~/lib/clientStage'
import { resolveLocale } from '~/lib/localePreference'

const auth = useAuthStore()
const client = useClientStore()
const route = useRoute()
const { getMe } = useClientMeApi()
const { applyLocale } = useAppLocale()

/**
 * Only honoured when it belongs to whoever just signed in — see
 * lib/localePreference.ts. Read here rather than in the locale plugin because
 * the check needs `clientGlobalId`, which does not exist until `/me` answers,
 * and the splash shown until then carries no text to flash.
 */
const localePreference = useCookie<unknown>('client_locale', { default: () => null })
const { t } = useI18n()

const failed = computed(() => !!auth.authError && !auth.isAuthenticating)

/**
 * `?redirect=` is set by middleware/onboarding.ts when a genuinely failed
 * auth attempt bounces a gated hard-load back here, so a successful retry
 * can still land where the user meant to go. It is attacker-influenced (a
 * query param on a URL someone else could craft or share), so only a
 * same-origin, path-only value is honored — anything else (a scheme,
 * protocol-relative `//host`, or the `/\host` backslash-as-slash browser
 * quirk) is rejected by checking that parsing it against a fixed base
 * origin doesn't change that origin.
 */
function sanitizeRedirect(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return null
  try {
    const base = 'http://localhost'
    const parsed = new URL(raw, base)
    if (parsed.origin !== base) return null
    return parsed.pathname + parsed.search + parsed.hash
  } catch {
    return null
  }
}

/**
 * Single entry point. Authenticate, load the client, then hand off:
 *   startParam present  → that shop's booking flow
 *   startParam absent   → /appointments, the app's home screen
 * Onboarding and phone gates take precedence over both.
 */
/** Named so the retry button can re-run the whole resolution, not just re-auth. */
async function resolve() {
  await auth.initializeAuth()
  if (!auth.isAuthenticated) return

  const result = await getMe()
  if (!result.success || !result.data) {
    // Only a 401 reaches /auth-error (useApi redirects on nothing else), so a
    // 500 or a dropped connection would otherwise spin here forever with no
    // error set and therefore no retry button. A 2xx with a falsy body is the
    // same trap: `me` stays null, resolveClientStage sends us to `/`, and
    // navigateTo('/') from `/` is a no-op — so guard on the body too.
    if (!auth.authError) auth.authError = 'errors.unknown'
    return
  }

  // The backend's stored preference outranks the Telegram guess the locale
  // plugin made before paint.
  await applyLocale(
    resolveLocale(localePreference.value, client.me?.clientGlobalId, client.me?.language),
  )

  const shopId = auth.shopExternalId
  // A deep link names a shop, so open it. Everyone else lands on their
  // bookings: it is the app's home screen, and it carries a "new booking"
  // button through to /join, so a client with nothing booked is one tap from
  // the code entry screen rather than stranded on it.
  //
  // This used to probe /appointments first and send clients with none to /join.
  // The probe is gone — the list's own empty state says the same thing without
  // spending a request on the cold-start path, and guessing wrong sent a
  // returning client to "type a salon code" whenever that probe failed.
  const computedDestination = shopId ? `/shop/${shopId}` : '/appointments'
  // A validated ?redirect= (see sanitizeRedirect) is where the user actually
  // meant to go — prefer it over our own guess. It still goes through the
  // same stage gate below (computed on whichever destination wins), so a
  // redirect into a booking route can't skip the phone-verification gate.
  const destination = sanitizeRedirect(route.query.redirect) ?? computedDestination

  const gate = resolveClientStage(client.me, destination)
  await navigateTo(gate ?? destination, { replace: true })
}

onMounted(resolve)

async function retry() {
  auth.clearError()
  const ok = await auth.retryAuthentication()
  if (ok) await resolve()
  else if (!auth.authError) auth.authError = 'errors.unknown'
}
</script>

<template>
  <section class="screen-center flex flex-col items-center justify-center gap-4">
    <template v-if="failed">
      <p class="text-center text-sm text-fg-muted">{{ t(auth.authError ?? 'errors.unknown') }}</p>
      <Button variant="secondary" :disabled="auth.isAuthenticating" @click="retry">
        {{ t('common.retry') }}
      </Button>
    </template>
    <!-- Full-bleed and fixed, so it ignores this section's centring entirely. -->
    <AppSplash v-else />
  </section>
</template>

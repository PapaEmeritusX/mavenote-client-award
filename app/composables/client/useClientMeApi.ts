import { useApi } from '~/composables/useApi'
import { useClientStore } from '~/stores/client'
import { meCache, ME_CACHE_TTL_MS } from '~/composables/client/meCache'
import type {
  ApiResult,
  ClientMe,
  OnboardingProfileRequest,
  PhoneVerifyRequest,
} from '~/types/api/client'

/**
 * Bounds how long `ensureMe()` (and therefore middleware/onboarding.ts) will
 * block first paint on a slow/hanging `/v0/client/me`. Chosen to comfortably
 * exceed a normal round trip while still being short next to a user's
 * patience for a blank screen on a poor connection.
 */
const ENSURE_ME_TIMEOUT_MS = 5000

export function useClientMeApi() {
  const { request } = useApi()
  const store = useClientStore()

  /** Every endpoint here returns the full ClientMe, so cache it centrally. */
  const capture = (result: ApiResult<ClientMe>) => {
    if (result.success) store.setMe(result.data)
    return result
  }

  const getMe = () => request<ClientMe>('/v0/client/me').then(capture)

  return {
    getMe,

    /**
     * Fetches `me` at most once per short burst via a module-level
     * single-flight/TTL cache (see meCache.ts). Only middleware/onboarding.ts
     * calls this today; the splash (index.vue's resolve()) calls getMe()
     * directly and converges with the middleware via `client.me` instead —
     * see meCache.ts's doc comment.
     *
     * Time-boxed to ENSURE_ME_TIMEOUT_MS: a slow backend must not hang first
     * paint on the full round trip. On timeout this resolves anyway and the
     * caller proceeds with `me` still null — the underlying fetch is NOT
     * cancelled, keeps running in the background, and will still populate
     * meCache normally when it completes (see asyncCache.ts), so the next
     * navigation gets a clean retry. A timeout never touches auth state and
     * never writes a synthetic value into the cache.
     */
    ensureMe: (): Promise<void> =>
      Promise.race([
        meCache.run(getMe, ME_CACHE_TTL_MS).then(() => undefined),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ENSURE_ME_TIMEOUT_MS)),
      ]),

    updateProfile: (body: OnboardingProfileRequest) =>
      request<ClientMe>('/v0/client/onboarding/profile', { method: 'POST', body }).then(capture),

    /** `payload` is the raw signed string from useTelegramContact. */
    verifyPhone: (payload: string) =>
      request<ClientMe>('/v0/client/phone/verify', {
        method: 'POST',
        body: { contactPayload: payload } satisfies PhoneVerifyRequest,
      }).then(capture),
  }
}

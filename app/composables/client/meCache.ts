import { createSingleFlightTtl } from '~/lib/asyncCache'
import type { ApiResult, ClientMe } from '~/types/api/client'

/**
 * Module-level single-flight/TTL cache around `GET /v0/client/me`.
 *
 * Kept in its own module (rather than inline in useClientMeApi.ts) so it has
 * no dependency on the client store — stores/client.ts needs to invalidate it
 * from `clearClientData()`, and importing useClientMeApi.ts there (which
 * itself imports useClientStore) would be circular.
 *
 * Only `ensureMe()` (used by middleware/onboarding.ts) reads or writes this
 * cache. The splash (app/pages/index.vue's `resolve()`) calls `getMe()`
 * directly and never touches it — it converges with the middleware via
 * `client.me` instead: whichever side populates the store first, the other's
 * `if (!client.me)` check is already false and it skips fetching again. This
 * cache exists to collapse concurrent/rapid `ensureMe()` callers (e.g. a
 * burst of gated-route navigations) onto one request. See app/lib/asyncCache.ts.
 */
export const meCache = createSingleFlightTtl<ApiResult<ClientMe>>({
  cacheable: (result) => result.success,
})

/**
 * Long enough to collapse one navigation burst (middleware -> page mount),
 * short enough that stale data is never served across a meaningful gap.
 */
export const ME_CACHE_TTL_MS = 3000

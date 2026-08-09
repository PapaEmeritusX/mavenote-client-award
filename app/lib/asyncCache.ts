/**
 * Generic async-request utilities.
 *
 * - `createSingleFlightTtl` collapses concurrent callers onto one in-flight
 *   request and optionally serves a cached result for a short window, so a
 *   value read by middleware, a redirect, and a page's onMounted is fetched
 *   once per navigation rather than three times.
 * - `withReauthRetry` turns a single 401 into one silent re-auth + retry
 *   instead of an immediate logout, which prevents the logout -> token-cleared
 *   -> reopen -> fresh-login churn loop.
 */

export interface SingleFlightTtl<T> {
  /**
   * Run `fetcher`, deduping concurrent calls. If `maxAgeMs > 0` and a cached
   * value is younger than `maxAgeMs`, the cached value is returned without
   * calling `fetcher`.
   */
  run(fetcher: () => Promise<T>, maxAgeMs?: number): Promise<T>;
  /** Drop any cached value so the next call refetches. */
  invalidate(): void;
}

export function createSingleFlightTtl<T>(options?: {
  now?: () => number;
  /** Only values for which this returns true are cached for TTL reuse. */
  cacheable?: (value: T) => boolean;
}): SingleFlightTtl<T> {
  const now = options?.now ?? Date.now;
  const cacheable = options?.cacheable ?? (() => true);

  let inFlight: Promise<T> | null = null;
  let cached: { value: T; at: number } | null = null;
  // Bumped by invalidate(). A fetch captures the generation it started under;
  // if invalidate() runs before that fetch resolves, its result is stale —
  // it must still resolve for whoever is already awaiting the promise (see
  // below), but must not repopulate `cached` or clobber a newer `inFlight`.
  let generation = 0;

  function run(fetcher: () => Promise<T>, maxAgeMs = 0): Promise<T> {
    if (maxAgeMs > 0 && cached && now() - cached.at < maxAgeMs) {
      return Promise.resolve(cached.value);
    }
    if (inFlight) return inFlight;

    const startedAt = generation;
    inFlight = (async () => {
      try {
        const value = await fetcher();
        // Discard rather than cache a result superseded by an invalidate()
        // that happened while this fetch was in flight — e.g. clearClientData()
        // running mid-request must not let a previous account's `/me` response
        // re-seed the cache once it finally lands. The value is still
        // RETURNED below: a caller that already has a handle on this exact
        // promise (started before the invalidate) must still get its answer.
        if (startedAt === generation && cacheable(value)) {
          cached = { value, at: now() };
        }
        return value;
      } finally {
        // Only clear the slot if it's still ours. If invalidate() ran during
        // this fetch, it already nulled `inFlight` itself and a later caller
        // may have since started a newer fetch in it — don't stomp on that.
        if (startedAt === generation) inFlight = null;
      }
    })();

    return inFlight;
  }

  function invalidate() {
    cached = null;
    generation++;
    inFlight = null;
  }

  return { run, invalidate };
}

/**
 * Run `operation`; if its result is an auth error, attempt a single silent
 * re-auth and retry exactly once. `onAuthFailure` is invoked only when the
 * session genuinely cannot be recovered (re-auth failed, or the retry still
 * returned an auth error) — that is the only point at which the caller should
 * log out.
 */
export async function withReauthRetry<T>(
  operation: () => Promise<T>,
  opts: {
    isAuthError: (result: T) => boolean;
    reauth: () => Promise<boolean>;
    onAuthFailure: () => void | Promise<void>;
  }
): Promise<T> {
  const first = await operation();
  if (!opts.isAuthError(first)) return first;

  const reauthed = await opts.reauth();
  if (!reauthed) {
    await opts.onAuthFailure();
    return first;
  }

  const second = await operation();
  if (opts.isAuthError(second)) {
    await opts.onAuthFailure();
  }
  return second;
}

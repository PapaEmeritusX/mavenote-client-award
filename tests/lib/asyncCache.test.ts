import { describe, it, expect, vi } from 'vitest'
import { withReauthRetry, createSingleFlightTtl } from '~/lib/asyncCache'

describe('withReauthRetry', () => {
  it('returns immediately when the first attempt is not an auth error', async () => {
    const operation = vi.fn().mockResolvedValue('ok')
    const reauth = vi.fn()
    const onAuthFailure = vi.fn()

    const result = await withReauthRetry(operation, {
      isAuthError: (r) => r === '401',
      reauth,
      onAuthFailure,
    })

    expect(result).toBe('ok')
    expect(operation).toHaveBeenCalledTimes(1)
    expect(reauth).not.toHaveBeenCalled()
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('re-auths and retries exactly once on an auth error', async () => {
    const operation = vi.fn()
      .mockResolvedValueOnce('401')
      .mockResolvedValueOnce('ok')
    const reauth = vi.fn().mockResolvedValue(true)
    const onAuthFailure = vi.fn()

    const result = await withReauthRetry(operation, {
      isAuthError: (r) => r === '401',
      reauth,
      onAuthFailure,
    })

    expect(result).toBe('ok')
    expect(operation).toHaveBeenCalledTimes(2)
    expect(reauth).toHaveBeenCalledTimes(1)
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('gives up without retrying when re-auth itself fails', async () => {
    const operation = vi.fn().mockResolvedValue('401')
    const reauth = vi.fn().mockResolvedValue(false)
    const onAuthFailure = vi.fn()

    const result = await withReauthRetry(operation, {
      isAuthError: (r) => r === '401',
      reauth,
      onAuthFailure,
    })

    expect(result).toBe('401')
    expect(operation).toHaveBeenCalledTimes(1)
    expect(onAuthFailure).toHaveBeenCalledTimes(1)
  })

  it('calls onAuthFailure when the retry still returns an auth error', async () => {
    const operation = vi.fn().mockResolvedValue('401')
    const reauth = vi.fn().mockResolvedValue(true)
    const onAuthFailure = vi.fn()

    const result = await withReauthRetry(operation, {
      isAuthError: (r) => r === '401',
      reauth,
      onAuthFailure,
    })

    expect(result).toBe('401')
    expect(operation).toHaveBeenCalledTimes(2)
    expect(onAuthFailure).toHaveBeenCalledTimes(1)
  })
})

describe('createSingleFlightTtl', () => {
  it('collapses concurrent callers onto one in-flight request', async () => {
    const fetcher = vi.fn().mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve('v'), 5)),
    )
    const sf = createSingleFlightTtl<string>()

    const [a, b, c] = await Promise.all([sf.run(fetcher), sf.run(fetcher), sf.run(fetcher)])

    expect([a, b, c]).toEqual(['v', 'v', 'v'])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('serves a cached value inside the TTL window', async () => {
    let now = 1000
    const fetcher = vi.fn().mockResolvedValue('v')
    const sf = createSingleFlightTtl<string>({ now: () => now })

    await sf.run(fetcher, 500)
    now = 1400
    await sf.run(fetcher, 500)

    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('refetches once the TTL window has passed', async () => {
    let now = 1000
    const fetcher = vi.fn().mockResolvedValue('v')
    const sf = createSingleFlightTtl<string>({ now: () => now })

    await sf.run(fetcher, 500)
    now = 1600
    await sf.run(fetcher, 500)

    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('does not cache values rejected by the cacheable predicate', async () => {
    let now = 1000
    const fetcher = vi.fn().mockResolvedValue('bad')
    const sf = createSingleFlightTtl<string>({
      now: () => now,
      cacheable: (v) => v !== 'bad',
    })

    await sf.run(fetcher, 500)
    await sf.run(fetcher, 500)

    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('refetches after invalidate()', async () => {
    let now = 1000
    const fetcher = vi.fn().mockResolvedValue('v')
    const sf = createSingleFlightTtl<string>({ now: () => now })

    await sf.run(fetcher, 5000)
    sf.invalidate()
    await sf.run(fetcher, 5000)

    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('does not serve a result that resolves after invalidate() to a later caller, but still resolves it for whoever was already awaiting it', async () => {
    let now = 1000
    let resolveStale: (v: string) => void = () => {}
    const stale = new Promise<string>((resolve) => {
      resolveStale = resolve
    })
    const fetcher = vi.fn().mockImplementationOnce(() => stale).mockResolvedValueOnce('fresh')
    const sf = createSingleFlightTtl<string>({ now: () => now })

    // Kick off a slow fetch (e.g. a /me request), then invalidate mid-flight
    // (e.g. clearClientData() running before it lands).
    const pending = sf.run(fetcher, 5000)
    sf.invalidate()

    // A later caller, arriving after invalidate(), must get a fresh fetch —
    // not whatever the superseded request eventually resolves to.
    const later = await sf.run(fetcher, 5000)
    expect(later).toBe('fresh')
    expect(fetcher).toHaveBeenCalledTimes(2)

    // The superseded request finally resolves. The caller that was already
    // awaiting it still gets an answer...
    resolveStale('stale')
    expect(await pending).toBe('stale')

    // ...but it must not have clobbered the cache with stale data: a caller
    // right after still gets the fresh cached value, not a re-fetch or the
    // stale one.
    const afterStaleResolved = await sf.run(fetcher, 5000)
    expect(afterStaleResolved).toBe('fresh')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

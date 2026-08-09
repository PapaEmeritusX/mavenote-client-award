import { $fetch, type FetchOptions } from 'ofetch'
import { withReauthRetry } from '~/lib/asyncCache'
import { createLogger } from '~/lib/logger'
import type { ApiError, ApiResult } from '~/types/api/client'
import { useAuthStore } from '~/stores/auth'

const log = createLogger('Api')

export interface RequestOpts {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | boolean | undefined>
  /** Default true. Set false for endpoints that must not carry a bearer token. */
  auth?: boolean
  headers?: Record<string, string>
}

/**
 * Shape any thrown value into our ApiError. The backend's documented failure
 * body is { code, status, message, errors }; anything else (network failure,
 * HTML error page, thrown string) gets a synthetic error so callers never see
 * an exception.
 */
export function toApiError(e: unknown): ApiError {
  const err = e as {
    data?: Partial<ApiError>
    status?: number
    statusCode?: number
    statusText?: string
    message?: string
  }

  const httpStatus = err?.status ?? err?.statusCode ?? 0
  const body = err?.data

  if (body && typeof body === 'object' && typeof body.message === 'string') {
    return {
      code: body.code ?? String(httpStatus || 'ERROR'),
      status: body.status ?? err?.statusText ?? 'ERROR',
      message: body.message,
      errors: body.errors ?? null,
      httpStatus,
    }
  }

  return {
    code: httpStatus ? String(httpStatus) : 'NETWORK_ERROR',
    status: err?.statusText ?? 'ERROR',
    message: err?.message ?? 'Request failed',
    errors: null,
    httpStatus,
  }
}

export const useApi = () => {
  const config = useRuntimeConfig()
  const nuxtApp = useNuxtApp()
  const apiBase = config.public.apiBase as string

  const currentLocale = (): string => {
    const i18n = (nuxtApp as unknown as { $i18n?: { locale?: { value?: string } } }).$i18n
    return i18n?.locale?.value ?? 'ru'
  }

  const rawFetch = <T>(path: string, opts: RequestOpts): Promise<T> => {
    const auth = useAuthStore()
    const useBearer = opts.auth !== false
    const token = useBearer ? auth.token : null

    const fetchOptions: FetchOptions<'json'> = {
      method: opts.method ?? 'GET',
      headers: {
        'Accept-Language': currentLocale(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.headers ?? {}),
      },
    }

    if (opts.body !== undefined) fetchOptions.body = opts.body as never
    if (opts.query !== undefined) fetchOptions.query = opts.query

    return $fetch<T>(`${apiBase}${path}`, fetchOptions)
  }

  /**
   * Never throws. On a 401 for an authenticated call it re-auths once and
   * retries; only a persistent failure escalates to handleAuthError().
   */
  const request = async <T>(path: string, opts: RequestOpts = {}): Promise<ApiResult<T>> => {
    const run = async (): Promise<ApiResult<T>> => {
      try {
        const data = await rawFetch<T>(path, opts)
        return { success: true, data }
      } catch (e) {
        const error = toApiError(e)
        log.warn(`${opts.method ?? 'GET'} ${path} failed`, error.code, error.httpStatus)
        return { success: false, error }
      }
    }

    const isAuthEndpoint = path.startsWith('/v0/auth/')
    if (opts.auth === false || isAuthEndpoint) return run()

    const auth = useAuthStore()
    return withReauthRetry<ApiResult<T>>(run, {
      isAuthError: (r) => !r.success && r.error.httpStatus === 401,
      reauth: () => auth.authenticate(),
      // handleAuthError() only clears state and hands back where to go; it
      // never navigates itself (see its doc comment in stores/auth.ts). This
      // is the generic call site for every useApi consumer, most of which
      // are NOT inside route middleware (component methods, onMounted, event
      // handlers), so navigating here is what actually moves those callers to
      // /auth-error. When this IS reached from inside middleware (via
      // middleware/onboarding.ts's ensureMe()), Nuxt discards navigateTo()'s
      // return value here — that's expected and harmless; that middleware
      // performs its own `return navigateTo(...)` after ensureMe() resolves.
      onAuthFailure: async () => {
        const target = auth.handleAuthError()
        await navigateTo(target, { replace: true })
      },
    })
  }

  return { request, toApiError }
}

import { defineStore } from 'pinia'
import { $fetch } from 'ofetch'
import { createLogger } from '~/lib/logger'
import type { ClientLoginResponse } from '~/types/api/client'
import { useClientStore } from '~/stores/client'
import { isTelegramEnvironment } from '~/composables/telegram/useTelegram'

const log = createLogger('Auth')

const PUBLIC_PATH = /\/(terms|privacy)(\/|$)/
const SHOP_PREFIX = 'shop_'

/** Treat a token as expired this many ms early, to absorb clock skew. */
const EXPIRY_SKEW_MS = 30_000

function isTokenExpired(jwt: string): boolean {
  try {
    const payloadPart = jwt.split('.')[1]
    if (!payloadPart) return true
    const payload = JSON.parse(atob(payloadPart)) as { exp?: number }
    if (!payload.exp) return true
    return Date.now() >= payload.exp * 1000 - EXPIRY_SKEW_MS
  } catch {
    return true
  }
}

export const useAuthStore = defineStore('auth', () => {
  const config = useRuntimeConfig()

  const token = useCookie<string | null>('client_jwt', {
    default: () => null,
    sameSite: 'lax',
    secure: !import.meta.dev,
    maxAge: 60 * 60 * 24 * 7,
  })

  const startParam = ref<string | null>(null)
  const isAuthenticated = ref(false)
  const isAuthenticating = ref(false)
  const authError = ref<string | null>(null)
  const hasAttemptedAuth = ref(false)

  const isReady = computed(() => hasAttemptedAuth.value && !isAuthenticating.value)
  const canMakeApiCalls = computed(() => isAuthenticated.value && !isAuthenticating.value)

  /**
   * The shop id, taken from the HMAC-verified startParam in the login
   * response. Never read from initDataUnsafe.
   */
  const shopExternalId = computed(() =>
    startParam.value?.startsWith(SHOP_PREFIX)
      ? startParam.value.slice(SHOP_PREFIX.length)
      : null,
  )

  /** Concurrent callers share one in-flight login rather than racing. */
  let authPromise: Promise<boolean> | null = null

  const clearDownstream = () => {
    try {
      useClientStore().clearClientData()
    } catch (e) {
      log.warn('failed to clear client store', e)
    }
  }

  const authenticate = async (): Promise<boolean> => {
    if (!import.meta.client) return false
    if (isAuthenticating.value && authPromise) return authPromise

    isAuthenticating.value = true
    authError.value = null

    authPromise = (async () => {
      try {
        const initData = window.Telegram?.WebApp?.initData
        if (!initData) {
          if (PUBLIC_PATH.test(window.location.pathname)) {
            log.warn('no initData but on a public page — not redirecting')
            return false
          }

          // Redirect only when we are genuinely OUTSIDE Telegram.
          // isTelegramEnvironment() also accepts initDataUnsafe.user,
          // TelegramWebviewProxy, and the tgWebAppData hash — any of which
          // being true but initData being empty means we are already inside
          // the WebView. Redirecting there just reopens this same Mini App
          // and can loop, so that case falls through to the retryable error
          // below instead of window.location.replace.
          if (!isTelegramEnvironment()) {
            const bot = config.public.clientBot as string
            if (bot) {
              window.location.replace(`https://t.me/${bot}/app`)
            } else {
              log.error('NUXT_PUBLIC_CLIENT_BOT is not set — cannot redirect out of the browser')
              // Otherwise authError stays null and the splash spins forever
              // with no retry button.
              authError.value = 'auth.openInTelegram'
            }
            return false
          }

          log.error('in Telegram but initData is empty — surfacing a retryable error')
          authError.value = 'auth.failed'
          return false
        }

        // initData is a REQUEST PARAMETER, not a JSON body.
        const form = new URLSearchParams({ initData })

        const res = await $fetch<ClientLoginResponse>(
          `${config.public.apiBase}/v0/auth/client-login`,
          {
            method: 'POST',
            body: form,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          },
        )

        if (!res?.token) throw new Error('login response carried no token')

        token.value = res.token
        startParam.value = res.startParam ?? null
        isAuthenticated.value = true
        authError.value = null

        // A different Telegram account may be behind this login.
        clearDownstream()

        log.debug('authenticated', { hasShop: !!shopExternalId.value })
        return true
      } catch (e) {
        const err = e as { status?: number; statusCode?: number; message?: string }
        const status = err?.status ?? err?.statusCode
        token.value = null
        isAuthenticated.value = false

        if (status === 401) authError.value = 'auth.failed'
        else if (status && status >= 500) authError.value = 'auth.serverError'
        else if (err?.message?.includes('fetch')) authError.value = 'auth.networkError'
        else authError.value = 'auth.failed'

        log.error('authentication failed', status, err?.message)
        return false
      } finally {
        isAuthenticating.value = false
        hasAttemptedAuth.value = true
        authPromise = null
      }
    })()

    return authPromise
  }

  const initializeAuth = async () => {
    hasAttemptedAuth.value = false

    if (token.value && !isTokenExpired(token.value)) {
      isAuthenticated.value = true
      hasAttemptedAuth.value = true
      // A reused token carries no startParam, so a deep link must still be
      // resolved through a login. Only skip when there is nothing to resolve.
      const hasDeepLink = !!window.Telegram?.WebApp?.initDataUnsafe?.start_param
      if (!hasDeepLink) {
        log.debug('reusing valid token')
        return
      }
      log.debug('valid token but a deep link is present — re-logging in for startParam')

      // This re-login is opportunistic — it only exists to resolve
      // startParam for a deep link. The token we already have is a perfectly
      // valid session; snapshot it so a transient failure (a 500, a dropped
      // connection) can't throw away a working session over a hiccup.
      // authenticate() nulls `token`/`isAuthenticated` on any failure, so
      // without this a flaky re-login would silently log the user out.
      const previousToken = token.value
      const ok = await authenticate()
      if (!ok) {
        log.warn(
          'deep-link re-login failed — restoring the previous session without startParam',
          authError.value,
        )
        token.value = previousToken
        isAuthenticated.value = true
        authError.value = null
        hasAttemptedAuth.value = true
        startParam.value = null
      }
      return
    }

    await authenticate()
  }

  /**
   * Reached only after a silent re-auth + retry has already failed. Surfaces
   * an actionable error rather than silently logging out, which used to strand
   * users on an infinite splash.
   *
   * Clears session state and RETURNS the redirect target — it does not
   * navigate itself. `navigateTo()` called from deep inside a call chain that
   * originated in route middleware (e.g. `middleware/onboarding.ts`'s
   * `ensureMe()` → `useApi`'s `withReauthRetry` → here) returns a route
   * descriptor object instead of actually navigating; Nuxt only honors that
   * descriptor when it is `return`ed directly from the middleware function.
   * Calling `navigateTo` here unconditionally used to silently do nothing in
   * that case. Callers now navigate themselves, at the point where they know
   * whether that is safe.
   */
  const handleAuthError = () => {
    token.value = null
    isAuthenticated.value = false
    isAuthenticating.value = false
    hasAttemptedAuth.value = true
    authError.value = 'auth.failed'
    clearDownstream()
    return '/auth-error'
  }

  const logout = async () => {
    token.value = null
    startParam.value = null
    isAuthenticated.value = false
    authError.value = null
    hasAttemptedAuth.value = false
    clearDownstream()
    await navigateTo('/', { replace: true })
  }

  const retryAuthentication = async () => {
    hasAttemptedAuth.value = false
    return authenticate()
  }

  const clearError = () => {
    authError.value = null
  }

  return {
    token,
    startParam,
    isAuthenticated,
    isAuthenticating,
    authError,
    hasAttemptedAuth,
    isReady,
    canMakeApiCalls,
    shopExternalId,
    initializeAuth,
    authenticate,
    handleAuthError,
    logout,
    retryAuthentication,
    clearError,
  }
})

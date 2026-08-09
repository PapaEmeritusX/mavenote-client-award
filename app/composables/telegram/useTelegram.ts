/**
 * Typed access to the raw Telegram WebApp object. Kept dependency-free of
 * Nuxt auto-imports so it can be unit tested against a stubbed window.
 */
export function getWebApp() {
  if (typeof window === 'undefined') return null
  return window.Telegram?.WebApp ?? null
}

/**
 * Deliberate divergence from kapitel/plugins/telegram.client.ts:79-84.
 *
 * Object presence is NOT a signal. telegram-web-app.js — loaded in <head> by
 * nuxt.config.ts — assigns `window.Telegram.WebApp` (and `TelegramGameProxy`)
 * unconditionally at the top of its IIFE, so kapitel's check is true in any
 * browser and its redirect branch is dead code. Branch on init data instead:
 * that only exists when Telegram actually launched us.
 */
export function isTelegramEnvironment(): boolean {
  if (typeof window === 'undefined') return false
  const wa = window.Telegram?.WebApp
  return !!(
    wa?.initData ||
    wa?.initDataUnsafe?.user ||
    window.TelegramWebviewProxy ||
    window.location.hash.includes('tgWebAppData')
  )
}

/**
 * The clients that are actually a phone in a hand.
 *
 * `android_x` is Telegram's alternative Android build and reports its own
 * platform string; leaving it out treated those users as desktop, so they never
 * got the fullscreen layout the rest of Android does.
 *
 * Telegram Web is deliberately absent even though it runs on phones: it reports
 * `weba`/`webk` whatever the device, so there is no way to tell the two apart
 * from here, and guessing wrong on a laptop is the more visible mistake.
 */
export const MOBILE_PLATFORMS = ['android', 'android_x', 'ios'] as const

export function isMobilePlatform(platform: string | null | undefined): boolean {
  return (MOBILE_PLATFORMS as readonly string[]).includes(platform ?? '')
}

/** Semver-ish comparison matching Telegram's own isVersionAtLeast semantics. */
export function versionAtLeast(current: string, target: string): boolean {
  const a = current.split('.').map(Number)
  const b = target.split('.').map(Number)
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x > y) return true
    if (x < y) return false
  }
  return true
}

export function useTelegram() {
  const webApp = getWebApp()
  const platform = webApp?.platform ?? 'unknown'

  return {
    webApp,
    isTelegram: isTelegramEnvironment(),
    platform,
    isMobile: isMobilePlatform(platform),
    version: webApp?.version ?? '0.0',
    isVersionAtLeast: (v: string) =>
      webApp?.isVersionAtLeast?.(v) ?? versionAtLeast(webApp?.version ?? '0.0', v),
    languageCode: webApp?.initDataUnsafe?.user?.language_code ?? null,
    // Deliberately no startParamUnsafe export here. The shop id must come
    // from the login response's startParam, which the backend HMAC-verifies
    // — never from initDataUnsafe.start_param. Exporting the unverified
    // value would be the only way to violate that rule by autocomplete.
  }
}

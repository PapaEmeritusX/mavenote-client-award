import { init, viewport, on } from '@telegram-apps/sdk-vue'
import { createLogger } from '~/lib/logger'
import { getWebApp, isMobilePlatform, isTelegramEnvironment } from '~/composables/telegram/useTelegram'

const log = createLogger('Telegram')

/** The app is a single pitch-black theme, so every Telegram surface is black. */
const CHROME = '#000000'

const PUBLIC_PATH = /\/(terms|privacy)(\/|$)/

function updateSafeAreaCssVars() {
  const webapp = getWebApp()
  const root = document.documentElement

  if (!webapp) {
    root.style.removeProperty('--tg-in-telegram')
    return
  }

  root.style.setProperty('--tg-in-telegram', '1')

  if (webapp.safeAreaInset) {
    const s = webapp.safeAreaInset
    root.style.setProperty('--tg-safe-area-inset-top', `${s.top || 0}px`)
    root.style.setProperty('--tg-safe-area-inset-bottom', `${s.bottom || 0}px`)
    root.style.setProperty('--tg-safe-area-inset-left', `${s.left || 0}px`)
    root.style.setProperty('--tg-safe-area-inset-right', `${s.right || 0}px`)
  }

  if (webapp.contentSafeAreaInset) {
    const c = webapp.contentSafeAreaInset
    root.style.setProperty('--tg-content-safe-area-inset-top', `${c.top || 0}px`)
    root.style.setProperty('--tg-content-safe-area-inset-bottom', `${c.bottom || 0}px`)
    root.style.setProperty('--tg-content-safe-area-inset-left', `${c.left || 0}px`)
    root.style.setProperty('--tg-content-safe-area-inset-right', `${c.right || 0}px`)
  } else {
    // Pre-Bot-API-8.0 clients report nothing; 56px matches Telegram's header.
    root.style.setProperty('--tg-content-safe-area-inset-top', '56px')
  }

  // No derived offset is published from here. `--tg-top-offset` and
  // `--tg-bottom-offset` are calc()s over the four values above, declared in
  // main.css, so they stay correct without this function knowing who consumes
  // them. The previous `--tg-header-offset` was computed with Math.max() — the
  // insets add rather than subsume each other — and nothing ever read it.
}

export default defineNuxtPlugin(() => {
  if (typeof window === 'undefined') return

  const config = useRuntimeConfig()
  const bot = config.public.clientBot as string

  if (!isTelegramEnvironment()) {
    // Terms and privacy must stay reachable in a normal browser.
    if (PUBLIC_PATH.test(window.location.pathname)) {
      log.warn('Not in Telegram, but on a public page — no redirect')
      return
    }
    if (!bot) {
      log.error('NUXT_PUBLIC_CLIENT_BOT is not set — cannot redirect out of the browser')
      return
    }
    window.location.replace(`https://t.me/${bot}/app`)
    return
  }

  try {
    init()
  } catch (e) {
    log.warn('SDK init failed', e)
    return
  }

  const webapp = getWebApp()

  try {
    if (viewport.mount.isAvailable()) {
      // mount() is async and bindCssVars() is gated on the mounted signal, which
      // is only set inside mount()'s .then(). Calling them back-to-back throws
      // FunctionNotAvailableError on every boot, and the catch below turns that
      // into a permanently misleading "viewport mount failed" in the console.
      void viewport
        .mount()
        .then(() => {
          if (viewport.bindCssVars.isAvailable()) viewport.bindCssVars()
        })
        .catch((e) => log.warn('viewport mount failed', e))
    }
  } catch (e) {
    log.warn('viewport mount failed', e)
  }

  try {
    updateSafeAreaCssVars()
    // Values are not always populated on the first tick.
    setTimeout(updateSafeAreaCssVars, 100)
    setTimeout(updateSafeAreaCssVars, 500)
    on('content_safe_area_changed', updateSafeAreaCssVars)
    on('safe_area_changed', updateSafeAreaCssVars)
    on('viewport_changed', updateSafeAreaCssVars)
  } catch (e) {
    log.warn('safe area wiring failed', e)
  }

  try {
    /**
     * Sizing is a phone-only concern. On mobile the app takes the whole screen —
     * fullscreen where the client supports it, `expand()` as the pre-Bot-API-8
     * fallback so an older phone still gets full height.
     *
     * On desktop it asks for neither. `expand()` there stretches the Mini App to
     * the maximum height Telegram will give it, and this is a phone layout: a
     * 448px column of content in the middle of a desktop-height window is a lot
     * of black. Telegram's own default window size is the better shape, so the
     * right move is to leave it alone rather than to expand and then style
     * around it.
     */
    if (isMobilePlatform(webapp?.platform)) {
      if (webapp?.requestFullscreen) {
        webapp.requestFullscreen()
        on('fullscreen_changed', updateSafeAreaCssVars)
      } else {
        webapp?.expand?.()
      }
    }
  } catch (e) {
    log.warn('fullscreen/expand failed', e)
  }

  try {
    webapp?.disableVerticalSwipes?.()
  } catch (e) {
    log.warn('disableVerticalSwipes failed', e)
  }

  try {
    // The bottom bar is what Telegram paints in the strip around the iOS
    // keyboard, so it must match the page or a lighter band appears above the
    // keyboard. Single black theme means all three are the same value.
    webapp?.setBackgroundColor?.(CHROME)
    webapp?.setHeaderColor?.(CHROME)
    webapp?.setBottomBarColor?.(CHROME)
  } catch (e) {
    log.warn('chrome color set failed', e)
  }

  try {
    webapp?.lockOrientation?.()
    // `lock()` is not declared on ScreenOrientation in lib.dom (only `unlock()`),
    // so this needs a local widening or vue-tsc fails the typecheck gate.
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (o: 'portrait') => Promise<void>
    }
    void orientation.lock?.('portrait').catch(() => {})
  } catch {
    // Unsupported in several contexts; portrait is also enforced via meta.
  }

  try {
    for (const evt of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(evt, (e) => e.preventDefault(), { passive: false })
    }
    let lastTouchEnd = 0
    document.addEventListener(
      'touchend',
      (e) => {
        const now = Date.now()
        if (now - lastTouchEnd <= 300) e.preventDefault()
        lastTouchEnd = now
      },
      { passive: false },
    )
    document.body.style.touchAction = 'pan-x pan-y'
  } catch (e) {
    log.warn('zoom gesture blocking failed', e)
  }

  try {
    webapp?.ready?.()
  } catch (e) {
    log.warn('ready() failed', e)
  }
})

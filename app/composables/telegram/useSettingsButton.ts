import { onUnmounted } from 'vue'
import { getWebApp, versionAtLeast } from '~/composables/telegram/useTelegram'

/** Bot API version that introduced the settings entry in Telegram's own menu. */
const MIN_VERSION = '7.0'

/**
 * Telegram's settings entry — the one inside the ⋮ menu next to the close
 * button, not a control the page draws.
 *
 * Like the main button it is a single global widget, so the caller owns it
 * while shown and it is unbound on unmount.
 *
 * Absent below Bot API 7.0, and absent outside Telegram entirely, so every
 * call is a no-op there rather than a crash. That makes it unsuitable as the
 * *only* route to anything the client must be able to reach — it is fine for
 * language, which already defaults sensibly from Telegram's own.
 */
export function useSettingsButton() {
  let bound: (() => void) | null = null

  const button = () => {
    const app = getWebApp()
    if (!app) return undefined
    // `isVersionAtLeast` is absent on very old clients; fall back to comparing.
    const supported = app.isVersionAtLeast?.(MIN_VERSION) ?? versionAtLeast(app.version ?? '0.0', MIN_VERSION)
    return supported ? app.SettingsButton : undefined
  }

  const hide = () => {
    const sb = button()
    if (!sb) return
    if (bound) {
      sb.offClick(bound)
      bound = null
    }
    sb.hide()
  }

  const show = (onClick: () => void) => {
    const sb = button()
    if (!sb) return
    if (bound) sb.offClick(bound)
    bound = onClick
    sb.onClick(onClick)
    sb.show()
  }

  onUnmounted(hide)

  return { show, hide }
}

import { getWebApp } from '~/composables/telegram/useTelegram'

type ImpactStyle = 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'
type NotificationType = 'error' | 'success' | 'warning'

/**
 * Haptics are a nicety — every call is best-effort and silently no-ops off
 * device or on older clients.
 */
export function useHapticFeedback() {
  const haptic = () => getWebApp()?.HapticFeedback

  return {
    impact(style: ImpactStyle = 'light') {
      try {
        haptic()?.impactOccurred(style)
      } catch {
        /* not supported */
      }
    },
    notify(type: NotificationType) {
      try {
        haptic()?.notificationOccurred(type)
      } catch {
        /* not supported */
      }
    },
    selection() {
      try {
        haptic()?.selectionChanged()
      } catch {
        /* not supported */
      }
    },
  }
}

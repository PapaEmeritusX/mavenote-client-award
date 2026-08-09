import { onMounted, onUnmounted } from 'vue'
import { getWebApp } from '~/composables/telegram/useTelegram'

/**
 * Binds Telegram's native back button for the lifetime of the calling
 * component. Without the explicit offClick on unmount, handlers accumulate and
 * a single tap fires every previous page's handler.
 */
export function useTelegramBackButton(handler?: () => void) {
  const router = useRouter()
  const onClick = () => (handler ? handler() : router.back())

  const show = () => {
    const bb = getWebApp()?.BackButton
    if (!bb) return
    bb.onClick(onClick)
    bb.show()
  }

  const hide = () => {
    const bb = getWebApp()?.BackButton
    if (!bb) return
    bb.offClick(onClick)
    bb.hide()
  }

  onMounted(show)
  onUnmounted(hide)

  return { show, hide }
}

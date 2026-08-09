import { onUnmounted } from 'vue'
import { getWebApp } from '~/composables/telegram/useTelegram'

/**
 * Telegram's main button is a single global widget, so the caller owns it for
 * as long as it is shown. Hidden and unbound automatically on unmount.
 */
export function useMainButton() {
  let bound: (() => void) | null = null

  const button = () => getWebApp()?.MainButton

  const hide = () => {
    const mb = button()
    if (!mb) return
    if (bound) {
      mb.offClick(bound)
      bound = null
    }
    mb.hide()
  }

  const show = (text: string, onClick: () => void) => {
    const mb = button()
    if (!mb) return
    if (bound) mb.offClick(bound)
    bound = onClick
    mb.setText(text)
    // Single black theme: white pill, black label, matching --color-action.
    mb.setParams({ color: '#fafafa', text_color: '#000000' })
    mb.onClick(onClick)
    mb.show()
  }

  const setLoading = (loading: boolean) => {
    const mb = button()
    if (!mb) return
    if (loading) mb.showProgress(false)
    else mb.hideProgress()
  }

  const setEnabled = (enabled: boolean) => {
    const mb = button()
    if (!mb) return
    if (enabled) mb.enable()
    else mb.disable()
  }

  onUnmounted(hide)

  return { show, hide, setLoading, setEnabled }
}

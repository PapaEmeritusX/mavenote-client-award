// Imported explicitly rather than relying on Nuxt's auto-imports: the unit
// tests run without Nuxt's environment, and this module is worth testing.
import { computed, onUnmounted, reactive, watchEffect } from 'vue'
import { getWebApp } from '~/composables/telegram/useTelegram'

/**
 * Confirming before the app closes — but only when something is genuinely lost.
 *
 * Two mechanisms guard disjoint gestures and never both fire:
 *
 *  - Telegram's own `enableClosingConfirmation()` is the ONLY thing that can
 *    reach its chrome: the ✕, the header swipe, Android's system back. Its copy
 *    is fixed and supplied by Telegram in the user's own language; we cannot
 *    translate or change it.
 *  - Our edge-swipe exit calls `close()` ourselves, so it gets our popup.
 *
 * The native flag cannot cover Telegram's BackButton, and that is structural
 * rather than a gap: `BackButton.onClick` is documented as a plain alias for the
 * `backButtonClicked` event, so with no handler bound Telegram neither navigates
 * nor closes — there is no close for a confirmation to intercept.
 *
 * The swipe-exit popup is shown UNCONDITIONALLY, matching the merchant app. An
 * earlier version here asked only when something was genuinely unsaved; that was
 * overruled, because an edge swipe is easy to fire by accident and closing the
 * Mini App discards the session with no undo. What `hasUnsavedWork()` now
 * decides is the *wording*, not whether to ask — see layouts/default.vue.
 *
 * The native flag below is still conditional, and deliberately so: it guards a
 * different set of gestures (Telegram's own chrome), its copy is fixed by
 * Telegram and cannot be made to say any of this, and those gestures are
 * deliberate presses rather than accidental swipes.
 */

/**
 * Sources currently holding unsaved work. A Set of symbols rather than a
 * counter so a double-register or a missed cleanup cannot corrupt the state.
 */
const dirtySources = reactive(new Set<symbol>())

export const hasUnsavedWorkRef = computed(() => dirtySources.size > 0)

export function hasUnsavedWork(): boolean {
  return dirtySources.size > 0
}

/**
 * Register a source of unsaved work for the lifetime of the calling component.
 *
 * Only register **typed free text**. Re-pickable choices — a selected service, a
 * chosen date, an 8-digit code with a paste button — do not count as lost work.
 *
 * This no longer gates whether the exit popup appears (it always does); it
 * selects the stronger message, and it drives Telegram's own closing
 * confirmation, which still fires only when there is something to lose.
 */
export function useUnsavedWork(isDirty: () => boolean): void {
  const id = Symbol('unsaved-work')

  watchEffect(() => {
    if (isDirty()) dirtySources.add(id)
    else dirtySources.delete(id)
  })

  onUnmounted(() => dirtySources.delete(id))
}

/** Button id for the confirm action; anything else means stay. */
const LEAVE = 'leave'

/**
 * Ask before closing. Resolves true only on an explicit confirm.
 *
 * Fail-safe by construction: `showPopup` reports the pressed button's **id**,
 * and passes `null` when the popup was dismissed without one, while
 * `showConfirm` reports a **boolean** — two different shapes. Anything that is
 * not the exact confirm signal keeps the user in the app.
 */
export function confirmExit(message: string, title: string): Promise<boolean> {
  const webapp = getWebApp()

  if (webapp?.showPopup) {
    return new Promise((resolve) => {
      try {
        webapp.showPopup!(
          {
            title,
            message,
            buttons: [
              { id: LEAVE, type: 'destructive', text: title },
              { type: 'cancel' },
            ],
          },
          (buttonId) => resolve(buttonId === LEAVE),
        )
      } catch {
        resolve(false)
      }
    })
  }

  if (webapp?.showConfirm) {
    return new Promise((resolve) => {
      try {
        webapp.showConfirm!(`${title} ${message}`, (ok) => resolve(ok === true))
      } catch {
        resolve(false)
      }
    })
  }

  // Pre-6.2 client, or not in Telegram at all. Nothing to ask with — the caller
  // decides what that means; closing is the honest default since the user asked.
  return Promise.resolve(true)
}

/**
 * Close the app, standing down the native confirmation first.
 *
 * Whether Telegram prompts on a *programmatic* close is not documented — its
 * wording is "while the user is trying to close the Mini App", which is
 * ambiguous for a JS-initiated close. Disabling first costs nothing and makes
 * the question moot, so a user who has already confirmed our popup is never
 * asked a second time.
 */
export function closeApp(): void {
  const webapp = getWebApp()
  try {
    webapp?.disableClosingConfirmation?.()
  } catch {
    /* pre-6.2 */
  }
  webapp?.close()
}

/** Keep Telegram's own confirmation in step with our dirty state. */
export function syncNativeClosingConfirmation(dirty: boolean): void {
  const webapp = getWebApp()
  try {
    if (dirty) webapp?.enableClosingConfirmation?.()
    else webapp?.disableClosingConfirmation?.()
  } catch {
    /* pre-6.2 */
  }
}

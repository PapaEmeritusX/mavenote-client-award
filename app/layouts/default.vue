<script setup lang="ts">
import { swipeModeFor, registerSwipeBackHandler } from '~/lib/swipeNav'
import {
  closeApp,
  confirmExit,
  hasUnsavedWork,
  hasUnsavedWorkRef,
  syncNativeClosingConfirmation,
} from '~/composables/useExitGuard'
import { useSettingsButton } from '~/composables/telegram/useSettingsButton'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

/** `exit` on routes with nowhere to go back to — see lib/swipeNav.ts. */
const swipeMode = computed(() => swipeModeFor(route.path))

/**
 * The layout is the OUTERMOST handler of a completed swipe: it registers first,
 * so anything mounted later — an open sheet, a dialog — sits above it on the
 * stack and gets the gesture first.
 *
 * This replaces an earlier `{ capture: true }` window listener, which could not
 * work: the event is dispatched on `window` itself, so the phase is AT_TARGET,
 * where the capture flag is not consulted and listeners simply run in
 * registration order. The layout registered at app start and therefore always
 * won — an edge swipe closed the app out from under an open sheet.
 */
async function onSwipeBack(): Promise<boolean> {
  if (swipeMode.value === 'exit') {
    /*
     * Always ask — a product decision, matching the merchant app. An earlier
     * version asked only when `hasUnsavedWork()`, on the reasoning that a prompt
     * with nothing at stake teaches people to dismiss the one that matters. That
     * was overruled: an edge swipe is easy to fire by accident, closing the Mini
     * App discards the whole session, and there is no undo.
     *
     * The wording still varies, so the prompt is not pure noise — it names the
     * typed text when there is some, and otherwise just says the app will close.
     */
    const message = hasUnsavedWork() ? t('exit.unsaved') : t('exit.message')
    if (!(await confirmExit(message, t('exit.title')))) return true
    closeApp()
    return true
  }

  // `router.back()` on a directly-loaded route would leave the Mini App, since
  // there is no in-app history to pop. Telegram restores the last URL on
  // reopen, so this is a normal entry, not an edge case.
  if (history.state?.back) router.back()
  else void navigateTo('/', { replace: true })
  return true
}

/**
 * The stack is synchronous, so the async handler above is fired and the gesture
 * reported as consumed immediately — the await only orders our own popup.
 */
let unregister: (() => void) | null = null

/**
 * Telegram's own confirmation is the only thing that reaches its chrome (the ✕,
 * the header swipe, Android back). The layout mounts once per session, so it is
 * the single owner of that flag.
 */
watch(hasUnsavedWorkRef, syncNativeClosingConfirmation)

/**
 * Settings live in Telegram's own ⋮ menu rather than in a control the page
 * draws — the layout owns it because it has to be reachable from every screen,
 * and because the widget is global to the app, not to a route.
 */
const settingsOpen = ref(false)
const settings = useSettingsButton()
onMounted(() => settings.show(() => { settingsOpen.value = true }))

onMounted(() => {
  unregister = registerSwipeBackHandler(() => {
    void onSwipeBack()
    return true
  })
})

onUnmounted(() => {
  unregister?.()
  syncNativeClosingConfirmation(false)
})
</script>

<template>
  <!--
    `main-content` is not decorative and `h-dvh overflow-y-auto` is not a style
    choice: the ported keypad and useKeyboardAwareFocus both locate their
    scroll container with `closest('.main-content')`, and silently skip the
    reveal-and-pad behavior when it is absent. This makes the app
    container-scrolled rather than document-scrolled — see docs/keyboard.md.
  -->
  <!--
    The safe-area padding is declared in main.css's `.main-content` rule, not
    bound here. It used to be an inline :style, which put it in the same CSSOM
    slot that GlassNumericKeypad's revealAndPad() writes and restores — two
    owners for one property on one element. The stylesheet now declares it and
    the keypad's inline write is a clean temporary override. See
    docs/keyboard.md.

    It also used to pad the top by the *content* inset alone, which left
    content under the notch in fullscreen; the two insets add. See main.css.
  -->
  <!--
    A flex column, because TelegramDragHandle below is an in-flow sibling of
    the page. Page roots fill the screen with `flex-1` — never `min-h-dvh`,
    which ignores this element's padding and overflows by padTop+padBottom
    (measured 167px once the padding was correct), and never `min-h-full`,
    which ignores the handle's 28px. A page root that omits `flex-1`
    collapses to its content height and pins to the top, silently.
  -->
  <div class="main-content flex h-dvh flex-col overflow-y-auto bg-bg text-fg antialiased">
    <EdgeSwipeIndicator :mode="swipeMode" />
    <!--
      Sits above the page content, just under Telegram's own controls. Telegram's
      swipe-to-minimise is disabled app-wide (it fires on any downward drag,
      including a scroll); this hands it back only while the handle is held.
    -->
    <TelegramDragHandle />
    <slot />

    <SettingsSheet v-model="settingsOpen" />
  </div>
</template>

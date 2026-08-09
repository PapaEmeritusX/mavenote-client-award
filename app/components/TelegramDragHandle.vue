<script setup lang="ts">
import { getWebApp, useTelegram } from '~/composables/telegram/useTelegram'

/**
 * Swipe-down-to-minimise, without the accidental dismissals.
 *
 * Telegram's vertical swipe closes the Mini App, and it fires on any downward
 * drag — including one that begins as a scroll. `plugins/telegram.client.ts`
 * therefore disables it app-wide. This component gives it back deliberately: the
 * gesture is enabled only while the handle at the top of the screen is being
 * touched, so minimising feels like grabbing a native sheet and nothing else can
 * trigger it.
 *
 * Ported from the merchant app's header handle, with three changes:
 *
 * 1. The merchant only restores the gesture on `touchend`. If that event is
 *    never delivered — the WebView can swallow it when a gesture is taken over —
 *    vertical swipes stay enabled and the next incidental scroll dismisses the
 *    app. This re-disables on a timer, on unmount, and when the page is hidden.
 * 2. Desktop Telegram has no minimise gesture, so the handle is mobile-only
 *    rather than dead chrome.
 * 3. The fade is CSS-only and the "already seen" flag is module-level, so the
 *    hint appears once per session rather than on every navigation.
 */

/** Survives navigation: the affordance is a first-run hint, not a fixture. */
let hasFadedThisSession = false

const { isMobile } = useTelegram()

const visible = ref(!hasFadedThisSession)
const hasBeenShown = ref(false)

const FADE_AFTER_MS = 5000
/** Ceiling on how long the minimise gesture may stay armed without a touchend. */
const ARMED_TIMEOUT_MS = 4000

let fadeTimer: ReturnType<typeof setTimeout> | null = null
let armedTimer: ReturnType<typeof setTimeout> | null = null

function scheduleFade() {
  if (fadeTimer) clearTimeout(fadeTimer)
  fadeTimer = setTimeout(() => {
    visible.value = false
    hasFadedThisSession = true
  }, FADE_AFTER_MS)
}

function disarm() {
  if (armedTimer) {
    clearTimeout(armedTimer)
    armedTimer = null
  }
  try {
    getWebApp()?.disableVerticalSwipes?.()
  } catch {
    /* older client, or not in Telegram */
  }
}

function arm() {
  visible.value = true
  hasBeenShown.value = true
  scheduleFade()

  try {
    getWebApp()?.enableVerticalSwipes?.()
  } catch {
    return
  }

  // See note 1 above — never leave the gesture armed indefinitely.
  if (armedTimer) clearTimeout(armedTimer)
  armedTimer = setTimeout(disarm, ARMED_TIMEOUT_MS)
}

/** A backgrounded app that comes back must not still be armed. */
function onVisibilityChange() {
  if (document.visibilityState === 'hidden') disarm()
}

onMounted(() => {
  if (!hasFadedThisSession) scheduleFade()
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
  if (fadeTimer) clearTimeout(fadeTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  disarm()
})
</script>

<template>
  <!--
    Generous touch target, thin visual. The pill is a hint; the whole strip is
    grabbable, which is what makes the gesture findable without instructions.
  -->
  <div
    v-if="isMobile"
    class="drag-handle-area"
    aria-hidden="true"
    @touchstart.passive="arm"
    @touchend.passive="disarm"
    @touchcancel.passive="disarm"
  >
    <div
      class="drag-handle"
      :class="{ 'is-visible': visible, 'is-fading': hasBeenShown && !visible }"
    />
  </div>
</template>

<style scoped>
/*
 * Positioned in Telegram's own control band — below the dynamic island, level
 * with the ✕ and ⋮ buttons — rather than beneath it.
 *
 * The two insets stack: `--tg-safe-area-inset-top` clears the device notch, and
 * `--tg-content-safe-area-inset-top` is Telegram's chrome *on top of that*.
 * `.main-content` pads by the sum, so a normal flow child lands under the
 * buttons. Fixed positioning at the first inset, with the second as its height,
 * puts the handle exactly in the band between them.
 *
 * The pill is centred and 48px wide, so it never reaches the buttons, which sit
 * in the corners.
 */
.drag-handle-area {
  position: fixed;
  top: var(--tg-safe-area-inset-top, 0px);
  left: 0;
  right: 0;
  height: var(--tg-content-safe-area-inset-top, 0px);
  /* Keeps the strip grabbable if a client reports no content inset at all.
     The plugin requests fullscreen on mobile, where the band is real, so this
     floor only applies to the non-fullscreen fallback. */
  min-height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  /* Above page content, below the edge-swipe indicator (9999). */
  z-index: 40;
  cursor: grab;
  touch-action: none;
}

.drag-handle {
  width: 48px;
  height: 5px;
  border-radius: 3px;
  background: var(--color-border-strong);
  opacity: 0;
}

.drag-handle.is-visible {
  animation: handle-in 0.3s ease forwards;
}

.drag-handle.is-fading {
  animation: handle-out 3s ease forwards;
}

@keyframes handle-in {
  to {
    opacity: 1;
  }
}

@keyframes handle-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .drag-handle.is-visible,
  .drag-handle.is-fading {
    animation: none;
    opacity: 1;
  }
}
</style>

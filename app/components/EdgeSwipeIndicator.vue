<script setup lang="ts">
import { ChevronLeft, X } from 'lucide-vue-next'
import { useHapticFeedback } from '~/composables/telegram/useHapticFeedback'
import {
  EDGE_SWIPE_START_EVENT,
  EDGE_SWIPE_PROGRESS_EVENT,
  EDGE_SWIPE_CANCEL_EVENT,
  EDGE_SWIPE_BACK_EVENT,
  type EdgeSwipeProgressDetail,
  type EdgeSwipeSide,
} from '~/plugins/edge-swipe.client'

/**
 * The handle that follows an edge-swipe-back gesture.
 *
 * Ported from the merchant app. Its ~130 lines of light/dark colour branching
 * collapse to nothing here — this app has one theme — so what is left is the
 * geometry, the rubber-tension easing and the haptics, which are the parts worth
 * keeping.
 *
 * Purely visual: it never navigates. The layout decides what a completed swipe
 * means.
 */
const props = withDefaults(
  defineProps<{
    enabled?: boolean
    /** `exit` when the gesture would close the app rather than navigate. */
    mode?: 'back' | 'exit'
  }>(),
  { enabled: true, mode: 'back' },
)

const haptic = useHapticFeedback()

const isActive = ref(false)
const progress = ref(0)
const willTrigger = ref(false)
const side = ref<EdgeSwipeSide>('left')

const isExit = computed(() => props.mode === 'exit')
const isRight = computed(() => side.value === 'right')

/** Time the fade-out is given before the handle is removed. */
const FADE_MS = 200

/**
 * Rubber tension: the handle lags the finger about 3× at the start and catches
 * up by the trigger point, so the gesture feels elastic rather than linear.
 */
const tension = (p: number) => p * p

/** Just off-screen, so the handle's edge peeks in as soon as the touch starts. */
const START_OFFSET = -42
const MAX_TRAVEL = 28
const TENON_SIZE = 44

const travel = computed(() => START_OFFSET + tension(progress.value) * (MAX_TRAVEL - START_OFFSET))

const tenonStyle = computed(() => ({
  transform: `translateX(${isRight.value ? -travel.value : travel.value}px)`,
}))

/** The stripe grows from the edge to meet the centre of the handle. */
const lineStyle = computed(() => ({
  width: `${Math.max(0, travel.value + TENON_SIZE / 2)}px`,
}))

/**
 * The app is container-scrolled on `.main-content` (see docs/keyboard.md), not
 * document-scrolled, so freezing `document.body` — which is what the merchant
 * app does — would have no effect here.
 */
function setScrollLocked(locked: boolean) {
  const scroller = document.querySelector<HTMLElement>('.main-content')
  const target = scroller ?? document.body
  target.style.overflow = locked ? 'hidden' : ''
}

function onStart(event: Event) {
  if (!props.enabled) return
  side.value = (event as CustomEvent).detail?.side ?? 'left'
  progress.value = 0
  willTrigger.value = false
  isActive.value = true
  setScrollLocked(true)
  // No haptic here: iOS stays silent until the gesture commits.
}

function onProgress(event: Event) {
  if (!props.enabled || !isActive.value) return
  const detail = (event as CustomEvent<EdgeSwipeProgressDetail>).detail
  progress.value = detail.progress
  willTrigger.value = detail.willTrigger
  if (detail.reachedTrigger) haptic.impact('soft')
}

function onCancel() {
  if (!isActive.value) return
  setScrollLocked(false)
  progress.value = 0
  willTrigger.value = false
  setTimeout(() => {
    isActive.value = false
  }, FADE_MS)
}

function onBack() {
  if (!props.enabled) return
  setScrollLocked(false)
  haptic.impact('light')
  setTimeout(() => {
    isActive.value = false
    progress.value = 0
    willTrigger.value = false
  }, 50)
}

onMounted(() => {
  window.addEventListener(EDGE_SWIPE_START_EVENT, onStart)
  window.addEventListener(EDGE_SWIPE_PROGRESS_EVENT, onProgress)
  window.addEventListener(EDGE_SWIPE_CANCEL_EVENT, onCancel)
  window.addEventListener(EDGE_SWIPE_BACK_EVENT, onBack)
})

onUnmounted(() => {
  window.removeEventListener(EDGE_SWIPE_START_EVENT, onStart)
  window.removeEventListener(EDGE_SWIPE_PROGRESS_EVENT, onProgress)
  window.removeEventListener(EDGE_SWIPE_CANCEL_EVENT, onCancel)
  window.removeEventListener(EDGE_SWIPE_BACK_EVENT, onBack)
  // A gesture in flight when this unmounts would otherwise leave the scroller
  // frozen for good.
  setScrollLocked(false)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="enabled && isActive"
      class="edge-swipe"
      :class="{ 'is-trigger': willTrigger, 'is-exit': isExit, 'is-right': isRight }"
    >
      <div class="pull-line" :style="lineStyle" />
      <div class="tenon" :style="tenonStyle">
        <X v-if="isExit" :size="18" :stroke-width="2.5" class="tenon-icon" />
        <ChevronLeft v-else :size="20" class="tenon-icon" />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.edge-swipe {
  position: fixed;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  z-index: 9999;
  pointer-events: none;
  display: flex;
  align-items: center;
}

.pull-line {
  position: absolute;
  left: 0;
  height: 44px;
  background: var(--color-surface-raised);
  border-radius: 0;
}

.tenon {
  position: absolute;
  left: 0;
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--color-border-strong);
  border-left: none;
  border-radius: 0 22px 22px 0;
  background: var(--color-surface-raised);
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}

.tenon-icon {
  margin-left: 2px;
  color: var(--color-fg-muted);
}

/*
 * Committed state. Monochrome has no colour to shift to, so the handle inverts
 * instead — the strongest signal available without introducing a hue.
 */
.is-trigger .tenon {
  background: var(--color-fg);
  border-color: var(--color-fg);
}

.is-trigger .tenon-icon {
  color: var(--color-bg);
}

.is-trigger .pull-line {
  background: var(--color-border-strong);
}

/* Exit is the one case that earns the danger token: it closes the app. */
.is-exit .tenon-icon {
  color: var(--color-danger);
}

.is-exit.is-trigger .tenon {
  background: var(--color-danger);
  border-color: var(--color-danger);
}

.is-exit.is-trigger .tenon-icon {
  color: var(--color-fg);
}

.is-right {
  left: auto;
  right: 0;
}

.is-right .pull-line {
  left: auto;
  right: 0;
}

.is-right .tenon {
  left: auto;
  right: 0;
  border: 1.5px solid var(--color-border-strong);
  border-right: none;
  border-radius: 22px 0 0 22px;
}

.is-right .tenon-icon {
  margin-left: 0;
  margin-right: 2px;
  transform: scaleX(-1);
}

.is-right .is-exit .tenon-icon,
.is-exit.is-right .tenon-icon {
  margin-right: 0;
  transform: none;
}
</style>

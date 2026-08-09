import { createLogger } from '~/lib/logger'
/**
 * The edge zone and the handler stack both live in `lib/swipeNav.ts`, not here:
 * this module's body calls `defineNuxtPlugin`, so importing anything from it
 * drags that into every consumer — and the consumers now include components
 * with unit tests. This plugin owns the listeners; the registry is plain state.
 */
import { EDGE_THRESHOLD_PERCENT, dispatchSwipeBack } from '~/lib/swipeNav'

/**
 * Edge-swipe-to-go-back detection.
 *
 * Ported from the merchant app's `plugins/touch-gestures.client.ts`, minus its
 * `vue3-touch-events` registration — that library is registered there but never
 * used (no `v-touch` directive exists anywhere in that codebase), so it is not a
 * dependency here.
 *
 * This plugin only *detects*. It dispatches window events and decides nothing:
 * `EdgeSwipeIndicator` draws the handle, and whoever cares about the gesture
 * listens for `EDGE_SWIPE_BACK_EVENT`. That split is what lets an open sheet
 * intercept the swipe with `{ capture: true }` and close itself instead of
 * letting the layout navigate.
 */
const log = createLogger('EdgeSwipe')

export const EDGE_SWIPE_START_EVENT = 'edge-swipe-start'
export const EDGE_SWIPE_PROGRESS_EVENT = 'edge-swipe-progress'
export const EDGE_SWIPE_CANCEL_EVENT = 'edge-swipe-cancel'
export const EDGE_SWIPE_BACK_EVENT = 'edge-swipe-back'

/** Progress at which releasing will fire the action. */
export const TRIGGER_THRESHOLD = 0.8

export type EdgeSwipeSide = 'left' | 'right'

export interface EdgeSwipeProgressDetail {
  progress: number
  deltaX: number
  deltaY: number
  willTrigger: boolean
  side: EdgeSwipeSide
  /** True on the single frame the gesture first crosses the trigger point. */
  reachedTrigger: boolean
}

/** Pull distance, in px, that counts as full progress. */
const MIN_SWIPE_DISTANCE = 80
/** Past this much vertical movement the gesture is a scroll, not a swipe. */
const MAX_VERTICAL_DEVIATION = 100

export default defineNuxtPlugin(() => {
  if (typeof window === 'undefined') return

  let startX = 0
  let startY = 0
  let isEdgeTouch = false
  let side: EdgeSwipeSide = 'left'
  let hasReachedTrigger = false

  const progressFrom = (clientX: number) => {
    const delta = clientX - startX
    const travelled = side === 'right' ? -delta : delta
    return Math.max(0, Math.min(1, travelled / MIN_SWIPE_DISTANCE))
  }

  const onTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!touch) return

    startX = touch.clientX
    startY = touch.clientY

    const edge = window.innerWidth * EDGE_THRESHOLD_PERCENT
    const fromLeft = startX <= edge
    const fromRight = startX >= window.innerWidth - edge

    isEdgeTouch = fromLeft || fromRight
    if (!isEdgeTouch) return

    side = fromRight ? 'right' : 'left'
    hasReachedTrigger = false
    window.dispatchEvent(new CustomEvent(EDGE_SWIPE_START_EVENT, { detail: { side } }))
  }

  const onTouchMove = (event: TouchEvent) => {
    if (!isEdgeTouch) return

    const touch = event.touches[0]
    if (!touch) return

    const deltaX = touch.clientX - startX
    const deltaY = touch.clientY - startY

    // Enough vertical travel means the user is scrolling, not swiping back.
    if (Math.abs(deltaY) > MAX_VERTICAL_DEVIATION) {
      isEdgeTouch = false
      window.dispatchEvent(new CustomEvent(EDGE_SWIPE_CANCEL_EVENT))
      return
    }

    // Requires the listener to be non-passive; see the registration below.
    event.preventDefault()

    const progress = progressFrom(touch.clientX)
    const willTrigger = progress >= TRIGGER_THRESHOLD
    const reachedTrigger = willTrigger && !hasReachedTrigger
    if (reachedTrigger) hasReachedTrigger = true

    const detail: EdgeSwipeProgressDetail = {
      progress,
      deltaX,
      deltaY,
      willTrigger,
      side,
      reachedTrigger,
    }
    window.dispatchEvent(new CustomEvent(EDGE_SWIPE_PROGRESS_EVENT, { detail }))
  }

  const onTouchEnd = (event: TouchEvent) => {
    if (!isEdgeTouch) return

    const touch = event.changedTouches[0]
    const progress = touch ? progressFrom(touch.clientX) : 0
    const deltaY = touch ? Math.abs(touch.clientY - startY) : Infinity

    if (progress >= TRIGGER_THRESHOLD && deltaY <= MAX_VERTICAL_DEVIATION) {
      log.debug(`back gesture from the ${side} edge`)
      // The event stays for the indicator's visual wind-down; the action goes
      // through the stack, where precedence is explicit.
      window.dispatchEvent(new CustomEvent(EDGE_SWIPE_BACK_EVENT, { detail: { side } }))
      dispatchSwipeBack()
    } else {
      window.dispatchEvent(new CustomEvent(EDGE_SWIPE_CANCEL_EVENT))
    }

    isEdgeTouch = false
    hasReachedTrigger = false
  }

  document.addEventListener('touchstart', onTouchStart, { passive: true })
  // Not passive: onTouchMove calls preventDefault to stop the page scrolling
  // underneath the gesture.
  document.addEventListener('touchmove', onTouchMove, { passive: false })
  document.addEventListener('touchend', onTouchEnd, { passive: true })
  document.addEventListener('touchcancel', onTouchEnd, { passive: true })
})

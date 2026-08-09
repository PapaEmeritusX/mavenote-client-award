// Imported explicitly rather than relying on Nuxt's auto-imports, so this is
// testable outside Nuxt's environment — the same reason useExitGuard does it.
import { ref } from 'vue'
import { EDGE_THRESHOLD_PERCENT } from '~/lib/swipeNav'

/** Travel, in px, before a sideways drag counts as a swipe. */
const MIN_DISTANCE_PX = 60
/**
 * How much more horizontal than vertical the travel must be.
 *
 * A list is scrolled far more often than it is swiped, and a thumb arcs. Below
 * this ratio the gesture is treated as a scroll and ignored, which is the
 * difference between "swiping between tabs" and "the tab changes when I scroll".
 */
const DOMINANCE = 1.6

/**
 * No `onTouchMove`, and that is the design rather than an omission: this never
 * calls preventDefault and decides nothing until lift-off, so vertical scrolling
 * and pull-to-refresh keep the whole gesture until then.
 */
export interface HorizontalSwipe {
  onTouchStart: (event: TouchEvent) => void
  onTouchEnd: (event: TouchEvent) => void
}

/**
 * Swipe left/right over content to move between sibling views.
 *
 * Deliberately stays out of the screen edges: `plugins/edge-swipe.client.ts`
 * owns gestures starting there and uses them for back/exit. Two handlers both
 * claiming a drag that begins at the left edge would mean a swipe sometimes went
 * back and sometimes changed tab, which is worse than either alone. The excluded
 * width is imported rather than restated so the two can never disagree.
 *
 * `onLeft` fires on a leftward drag — the natural direction for "next" — and
 * `onRight` for the reverse.
 */
export function useHorizontalSwipe(onLeft: () => void, onRight: () => void): HorizontalSwipe {
  const startX = ref<number | null>(null)
  const startY = ref(0)

  function onTouchStart(event: TouchEvent) {
    const touch = event.touches[0]
    if (!touch) return

    const edge = window.innerWidth * EDGE_THRESHOLD_PERCENT
    if (touch.clientX <= edge || touch.clientX >= window.innerWidth - edge) {
      startX.value = null
      return
    }

    startX.value = touch.clientX
    startY.value = touch.clientY
  }

  function onTouchEnd(event: TouchEvent) {
    const from = startX.value
    startX.value = null
    if (from === null) return

    const touch = event.changedTouches[0]
    if (!touch) return

    const deltaX = touch.clientX - from
    const deltaY = Math.abs(touch.clientY - startY.value)

    if (Math.abs(deltaX) < MIN_DISTANCE_PX) return
    if (Math.abs(deltaX) < deltaY * DOMINANCE) return

    if (deltaX < 0) onLeft()
    else onRight()
  }

  return { onTouchStart, onTouchEnd }
}

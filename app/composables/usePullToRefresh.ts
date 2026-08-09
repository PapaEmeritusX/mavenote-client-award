// Imported explicitly rather than relying on Nuxt's auto-imports, so this is
// testable outside Nuxt's environment — the same reason useExitGuard does it.
import { computed, ref, type ComputedRef, type Ref } from 'vue'

/** How far the finger must travel before letting go actually refreshes. */
export const PULL_TRIGGER_PX = 64
/** The indicator stops here however far the finger keeps going. */
const PULL_MAX_PX = 96
/** Resistance, so the pull feels weighted rather than glued to the finger. */
const PULL_DAMPING = 0.5

export interface PullToRefresh {
  /** Px the indicator should be translated by right now. */
  offset: ComputedRef<number>
  /** Whether the indicator should be on screen at all. */
  visible: ComputedRef<boolean>
  /** Past the trigger point — the "let go now" cue. */
  armed: ComputedRef<boolean>
  /** True only while a finger is actively pulling, so transitions can be off. */
  dragging: Ref<boolean>
  /** True while `onRefresh` is in flight. */
  refreshing: Ref<boolean>
  onTouchStart: (event: TouchEvent) => void
  onTouchMove: (event: TouchEvent) => void
  onTouchEnd: () => void
}

/**
 * Can this element scroll itself, and does it have anywhere to go?
 *
 * Both halves matter: an `overflow-y: auto` box whose content fits is not a
 * scroller in any meaningful sense, and treating it as one would disable pull
 * over half the page.
 */
function isScrollable(el: Element): boolean {
  if (el.scrollHeight <= el.clientHeight) return false
  const overflowY = getComputedStyle(el).overflowY
  return overflowY === 'auto' || overflowY === 'scroll'
}

/**
 * Marks a subtree whose gestures are its own.
 *
 * Borrowed from vaul rather than invented, deliberately. The drawer library
 * already reads this attribute to decide whether a drag should slide the drawer,
 * and the elements that need to opt out of a pull are exactly the elements that
 * need to opt out of that — a map, most of all, which is panned in every
 * direction and lives inside both a drawer and this page. One attribute on the
 * map answers both, instead of each surface needing its own.
 */
const NO_DRAG_SELECTOR = '[data-vaul-no-drag]'

/**
 * Did this gesture begin somewhere that owns it?
 *
 * The page scroller being at the top is not enough to claim a downward drag.
 * Two kinds of thing inside it have a prior claim.
 *
 * A dropdown panel with its own `overflow-y: auto`: a finger dragging its option
 * list starts a gesture that — without this — is read as a pull,
 * `preventDefault`ed, and turned into a refresh indicator. The list then cannot
 * be scrolled at all.
 *
 * And anything marked `data-vaul-no-drag`. A map is the case that forced it: it
 * is `overflow: hidden`, so it is not a scroller and the check above never saw
 * it, and panning it downward pulled the page into a refresh instead of moving
 * the map.
 *
 * The inner claim wins outright rather than only when it is mid-scroll:
 * "sometimes this list scrolls and sometimes the page bounces, depending where
 * the list happens to be" is worse than never pulling from inside one.
 */
export function startsInsideNestedScroller(
  target: EventTarget | null,
  scroller: HTMLElement | null | undefined,
): boolean {
  if (!scroller || !(target instanceof Element)) return false

  let node: Element | null = target
  // Stops AT the scroller: it is the element the pull belongs to, and it is
  // scrollable by definition.
  while (node && node !== scroller) {
    if (isScrollable(node) || node.matches(NO_DRAG_SELECTOR)) return true
    node = node.parentElement
  }
  return false
}

/**
 * Pull down from the top of a scroller to refetch.
 *
 * `scroller` is a getter rather than an element because the scrolling element is
 * not always the one the handlers are bound to. On a page that owns its
 * scrollbar they are the same node; on a page that scrolls inside the layout's
 * `.main-content` the handlers ride the page element and the events bubble up to
 * it. Both work, because a non-passive `preventDefault` still cancels the scroll
 * during the bubble phase.
 *
 * The caller decides what refreshing means. Nothing here touches page state, so
 * a store-backed selection survives a refresh untouched — that is the caller's
 * to preserve or discard, not this composable's.
 */
export function usePullToRefresh(
  scroller: () => HTMLElement | null | undefined,
  onRefresh: () => Promise<void>,
): PullToRefresh {
  const pull = ref(0)
  const dragging = ref(false)
  const refreshing = ref(false)

  /** Null except during a pull that began at the very top. */
  let startY: number | null = null

  const offset = computed(() => (refreshing.value ? PULL_TRIGGER_PX : pull.value))
  const visible = computed(() => refreshing.value || pull.value > 0)
  const armed = computed(() => pull.value >= PULL_TRIGGER_PX)

  function onTouchStart(event: TouchEvent) {
    const el = scroller()
    // Only from a standing start at the top. Beginning mid-list would fight the
    // scroll, and beginning during a refresh would queue a second one.
    if (!el || refreshing.value || el.scrollTop > 0) return
    // A nested scroller — an open dropdown, say — owns its own gestures.
    if (startsInsideNestedScroller(event.target, el)) return
    startY = event.touches[0]?.clientY ?? null
  }

  function onTouchMove(event: TouchEvent) {
    if (startY === null) return
    const el = scroller()
    const delta = ((event.touches[0]?.clientY ?? 0) - startY) * PULL_DAMPING

    // Pulling up, or the content got away from the top mid-gesture: hand the
    // gesture back to the scroller rather than half-owning it.
    if (delta <= 0 || (el && el.scrollTop > 0)) {
      startY = null
      dragging.value = false
      pull.value = 0
      return
    }

    // Non-passive on purpose: without this the content rubber-bands out from
    // under the indicator on iOS. Callers must NOT bind this with `.passive`.
    event.preventDefault()
    dragging.value = true
    pull.value = Math.min(delta, PULL_MAX_PX)
  }

  async function onTouchEnd() {
    if (startY === null) return
    const travelled = pull.value
    startY = null
    dragging.value = false

    if (travelled < PULL_TRIGGER_PX || refreshing.value) {
      pull.value = 0
      return
    }

    // `offset` holds the indicator at the trigger point for as long as this runs.
    pull.value = 0
    refreshing.value = true
    try {
      await onRefresh()
    } finally {
      // Even a throwing refresh has to release the indicator, or the screen is
      // left spinning with no way back.
      refreshing.value = false
    }
  }

  return { offset, visible, armed, dragging, refreshing, onTouchStart, onTouchMove, onTouchEnd }
}

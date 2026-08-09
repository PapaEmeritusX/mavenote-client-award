/**
 * What an edge-swipe means on a given route.
 *
 * Pure so the policy can be tested without a router, the same way
 * `resolveClientStage` is.
 */

/**
 * Routes with nowhere to go back to. A swipe here closes the Mini App rather
 * than navigating, matching the merchant app.
 *
 * `/onboarding` and `/verify-phone` are included deliberately: they are gates,
 * and `middleware/onboarding.ts` would immediately send the client back to them,
 * so "back" from either is a loop, not a navigation.
 */
export const SWIPE_ROOT_PATHS = [
  '/',
  '/join',
  '/appointments',
  '/onboarding',
  '/verify-phone',
] as const

/**
 * How far in from a screen edge a touch must start to count as an edge swipe,
 * as a fraction of screen width.
 *
 * Here rather than in `plugins/edge-swipe.client.ts` because that plugin is not
 * importable outside Nuxt — its module body calls `defineNuxtPlugin`, so reading
 * the number from there drags that into anything importing it, tests included.
 * The plugin that owns this zone and the gestures that must avoid it both read
 * it from here, so the two can never drift apart.
 */
export const EDGE_THRESHOLD_PERCENT = 0.08

/**
 * Who acts on a completed back gesture, innermost first.
 *
 * An earlier version told overlays to intercept the window event with
 * `{ capture: true }`. That does not work: the event is dispatched **on
 * `window`**, so `window` is the target, the phase is AT_TARGET, and the DOM
 * spec does not consult the capture flag at target — every listener runs in
 * registration order instead. The layout registers at app start, so it always
 * won, and an edge swipe closed the whole app out from under an open sheet.
 *
 * An explicit LIFO stack makes precedence a property of the code rather than of
 * mount order. A handler returns true to say it consumed the gesture.
 *
 * The stack lives here, not in `plugins/edge-swipe.client.ts`, for the same
 * reason `EDGE_THRESHOLD_PERCENT` does: the plugin's module body calls
 * `defineNuxtPlugin`, so importing anything from it drags that into every
 * consumer — and its consumers now include components with unit tests. The
 * plugin owns the listeners and calls `dispatchSwipeBack()`; the registry is
 * plain state.
 */
export type SwipeBackHandler = () => boolean | void

const handlers: SwipeBackHandler[] = []

/** Returns an unregister function; call it on unmount. */
export function registerSwipeBackHandler(handler: SwipeBackHandler): () => void {
  handlers.push(handler)
  return () => {
    const at = handlers.lastIndexOf(handler)
    if (at !== -1) handlers.splice(at, 1)
  }
}

/** Innermost registered handler wins; the first to return true consumes it. */
export function dispatchSwipeBack(): void {
  for (let i = handlers.length - 1; i >= 0; i--) {
    if (handlers[i]?.() === true) return
  }
}

export type SwipeMode = 'back' | 'exit'

export function swipeModeFor(path: string): SwipeMode {
  // Tolerate a trailing slash so /join and /join/ behave identically.
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path
  return (SWIPE_ROOT_PATHS as readonly string[]).includes(normalized) ? 'exit' : 'back'
}

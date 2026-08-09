import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

/**
 * Nuxt auto-imports `ref`, `computed`, the lifecycle hooks and `useI18n`, so
 * components never import them. Vitest mounts those same components without the
 * Nuxt runtime, where the names simply do not exist — a component test fails on
 * `ref is not defined` before it can assert anything.
 *
 * The shim lives here rather than in the components: making three files import
 * explicitly while every other component in the app relies on auto-imports
 * would be the test dictating the shape of the code. The missing runtime is a
 * test-environment problem, so the patch belongs in the test environment.
 *
 * `useI18n` is a stub that echoes the key back. Component tests assert on keys
 * — the real translations are covered by the locale parity suite — and echoing
 * makes a missing key visible in the output instead of rendering as blank.
 */
Object.assign(globalThis, {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
  useI18n: () => ({ t: (key: string) => key, locale: ref('ru') }),
})

/**
 * jsdom implements no ResizeObserver, and v-calendar's Popover constructs one
 * from a watcher. Mounted alone the watcher never gets that far; in a full run
 * it flushes after its own file has finished and surfaces as an unhandled
 * rejection attributed to whichever file happens to be running — vitest's own
 * "this might cause false positive tests" case.
 *
 * A no-op is the honest stub: nothing under test asserts on resize behaviour,
 * and the alternative is a real observer polyfill for an event jsdom will never
 * fire.
 */
if (!('ResizeObserver' in globalThis)) {
  ;(globalThis as unknown as Record<string, unknown>).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

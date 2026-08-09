import { createLogger } from '~/lib/logger'

const log = createLogger('ChunkError')

/**
 * Recover from "Importing a module script failed".
 *
 * Routes are lazily imported, so navigating fetches a chunk whose filename
 * carries a build hash. When the build behind the app changes — a deploy, or a
 * dev-server restart — an already-open client still holds the old manifest and
 * asks for a file that no longer exists. The import rejects, and because it
 * happens inside the router it surfaces as an unhandled promise rejection with
 * the user simply stuck on the page.
 *
 * This is not a dev-only annoyance. Telegram keeps a Mini App alive in the
 * background for a long time, so a client that was opened before a deploy and
 * resumed after it hits exactly this on the next navigation.
 *
 * The fix is a hard reload at the route the user was trying to reach, which
 * fetches the current manifest. `reloadNuxtApp` is Nuxt's own helper for this
 * and dedupes repeated attempts.
 */
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('app:chunkError', ({ error }) => {
    const target = useRouter().currentRoute.value.fullPath
    log.warn('chunk failed to load, reloading at', target, error)
    reloadNuxtApp({ path: target, persistState: true })
  })

  // A chunk can also fail outside a route transition — a lazily-imported
  // component inside a page that is already open. The router hook above never
  // sees that one.
  if (import.meta.client) {
    window.addEventListener('unhandledrejection', (event) => {
      const message = String((event.reason as Error)?.message ?? event.reason ?? '')
      if (!/Importing a module script failed|Failed to fetch dynamically imported module/i.test(message)) {
        return
      }
      event.preventDefault()
      const target = useRouter().currentRoute.value.fullPath
      log.warn('dynamic import failed outside routing, reloading at', target)
      reloadNuxtApp({ path: target, persistState: true })
    })
  }
})

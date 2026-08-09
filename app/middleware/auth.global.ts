import { PUBLIC_PATHS } from '~/lib/clientStage'
import { useAuthStore } from '~/stores/auth'

export default defineNuxtRouteMiddleware((to) => {
  const auth = useAuthStore()

  // Authentication is still in flight — let the page render; the splash owns
  // the loading state.
  if (!auth.isReady) return

  if ((PUBLIC_PATHS as readonly string[]).includes(to.path)) return

  if (!auth.isAuthenticated) {
    return navigateTo('/', { replace: true })
  }
})

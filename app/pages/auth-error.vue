<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'

const auth = useAuthStore()
const { t } = useI18n()

/**
 * A successful retry clears authError but nothing else moves the user off this
 * page — `/auth-error` is in PUBLIC_PATHS, so the global middleware returns
 * early for it and never redirects an authenticated user away.
 */
async function retry() {
  const ok = await auth.retryAuthentication()
  if (ok) await navigateTo('/', { replace: true })
}
</script>

<template>
  <section class="screen-center flex flex-col items-center justify-center gap-4 text-center">
    <h1 class="text-base font-medium text-fg">{{ t('auth.failed') }}</h1>
    <Button variant="secondary" :disabled="auth.isAuthenticating" @click="retry">
      {{ t('common.retry') }}
    </Button>
  </section>
</template>

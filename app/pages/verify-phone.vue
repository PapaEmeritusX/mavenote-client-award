<script setup lang="ts">
import { useTelegramContact } from '~/composables/telegram/useTelegramContact'
import { useClientMeApi } from '~/composables/client/useClientMeApi'
import { meCache } from '~/composables/client/meCache'
import { useClientStore } from '~/stores/client'
import { i18nKeyForCode } from '~/types/api/errorCodes'

/**
 * Phone verification, reached only from a booking route — `resolveClientStage`
 * gates `/shop/:id/book` on `phoneVerified` and sends the client here.
 *
 * The pieces already existed and are unit tested; this screen is the wiring.
 */
definePageMeta({ middleware: 'onboarding' })

const route = useRoute()
const { t } = useI18n()
const { requestContactPayload, pollPhoneVerified, verifyInBotUrl } = useTelegramContact()
const { verifyPhone, getMe } = useClientMeApi()
const client = useClientStore()

type Stage = 'idle' | 'requesting' | 'verifying' | 'waitingInBot' | 'done'

const stage = ref<Stage>('idle')
const error = ref<string | null>(null)

const busy = computed(() => stage.value !== 'idle' && stage.value !== 'done')

/**
 * Where to go once the number is confirmed. The middleware forwards the route
 * the client was blocked from, so verification returns them to the booking they
 * were in the middle of rather than to a generic landing page.
 */
const returnTo = computed(() => {
  const raw = route.query.redirect
  const path = typeof raw === 'string' ? raw : null
  // Same-origin absolute paths only — never `//evil.com`, never a scheme.
  return path && /^\/(?!\/)/.test(path) ? path : '/appointments'
})

async function finish() {
  stage.value = 'done'
  // The gate reads `me` from the store; a stale pre-verification copy would
  // bounce the client straight back here.
  meCache.invalidate()
  await getMe()
  await navigateTo(returnTo.value, { replace: true })
}

async function share() {
  if (busy.value) return
  error.value = null
  stage.value = 'requesting'

  const result = await requestContactPayload()

  if (result.status === 'cancelled') {
    stage.value = 'idle'
    error.value = 'phone.declined'
    return
  }

  // Older clients, or an environment without the contact API. The bot chat is
  // the documented fallback: the user shares the contact there, and the Mini
  // App only learns about it by asking.
  if (result.status === 'unsupported') {
    stage.value = 'waitingInBot'
    window.open(verifyInBotUrl(), '_blank')
    const verified = await pollPhoneVerified(getMe)
    if (verified) return finish()
    stage.value = 'idle'
    error.value = 'phone.failed'
    return
  }

  stage.value = 'verifying'
  const response = await verifyPhone(result.payload)

  if (!response.success) {
    stage.value = 'idle'
    error.value =
      response.error.code === 'CLNB_2_2' ? 'phone.failed' : i18nKeyForCode(response.error.code)
    return
  }

  await finish()
}

/** Already verified — nothing to do here. */
onMounted(() => {
  if (client.phoneVerified) void navigateTo(returnTo.value, { replace: true })
})

const statusKey = computed(() => {
  if (stage.value === 'waitingInBot') return 'phone.waitingInBot'
  if (stage.value === 'verifying' || stage.value === 'requesting') return 'phone.verifying'
  return null
})
</script>

<template>
  <section class="flex flex-1 flex-col items-center justify-center gap-6 p-8">
    <header class="text-center">
      <h1 class="text-lg font-medium text-fg">{{ t('phone.title') }}</h1>
      <p class="mt-1 text-sm text-fg-muted">{{ t('phone.explain') }}</p>
    </header>

    <div class="w-full max-w-xs">
      <Button class="w-full" :disabled="busy" @click="share">
        {{ t('phone.share') }}
      </Button>

      <p v-if="statusKey" class="mt-3 text-center text-sm text-fg-subtle">
        {{ t(statusKey) }}
      </p>
      <p v-else-if="error" class="mt-3 text-center text-sm text-danger">
        {{ t(error) }}
      </p>

      <!--
        Always offered, not only after a failure: on a client where
        requestContact is unavailable the button above cannot succeed, and the
        bot chat is the documented way through.
      -->
      <a
        :href="verifyInBotUrl()"
        target="_blank"
        rel="noopener"
        class="mt-4 block text-center text-sm text-fg-subtle underline-offset-4 hover:underline"
      >
        {{ t('phone.openBot') }}
      </a>
    </div>
  </section>
</template>

<script setup lang="ts">
import { scrollFocusedInputIntoSafeArea } from '~/composables/useKeyboardAwareFocus'
import { useClientMeApi } from '~/composables/client/useClientMeApi'
import { meCache } from '~/composables/client/meCache'
import { useClientStore } from '~/stores/client'
import { useAuthStore } from '~/stores/auth'
import { validateProfile, NAME_MAX_LENGTH } from '~/lib/profileForm'
import { resolveAfterOnboarding } from '~/lib/onboardingNext'
import { i18nKeyForCode } from '~/types/api/errorCodes'

// Needed for a direct hard load: auth.global.ts returns early while `isReady`
// is false, and this middleware's ensureMe() is what populates the store. No
// redirect loop is possible — resolveClientStage returns null for this path
// unconditionally now that both gates are booking-scoped.
definePageMeta({ middleware: 'onboarding' })

const route = useRoute()
const { t } = useI18n()
const { updateProfile } = useClientMeApi()
const client = useClientStore()
const auth = useAuthStore()

/**
 * The route the middleware blocked to send the client here — the booking they
 * were making. Forwarded so finishing onboarding continues that booking rather
 * than dropping them back on the shop's picker. Validated same-origin below.
 */
const returnTo = computed(() => {
  const raw = route.query.redirect
  return typeof raw === 'string' ? raw : null
})

// Prefilled from the Telegram-seeded profile; both are `string | null` on
// ClientMe. That seeded value is often a nickname, which is why the hint under
// the heading says the salon sees this name — a booking matches the merchant's
// address-book contact from it, so a Telegram handle is not good enough.
const firstName = ref(client.me?.firstName ?? '')
const lastName = ref(client.me?.lastName ?? '')
const accepted = ref<boolean | 'indeterminate'>(client.me?.termsAccepted ?? false)

const error = ref<string | null>(null)
const errorField = ref<'firstName' | 'lastName' | null>(null)
const submitting = ref(false)

/** Reached with onboarding already done when a client returns to fix a name. */
const isEdit = computed(() => client.me?.onboardingComplete === true)

// `=== true` is an identity check on purpose: reka-ui models a checkbox as
// `boolean | 'indeterminate' | null`, and 'indeterminate' is truthy.
const complete = computed(() => accepted.value === true && firstName.value.trim().length > 0)

const submitLabel = computed(() => {
  if (submitting.value) return 'onboarding.saving'
  return isEdit.value ? 'common.save' : 'onboarding.submit'
})

/**
 * Reveals the focused field once the keyboard has actually appeared.
 *
 * `single: true` is required rather than preferred. The default path fires
 * fixed checkpoints at [0,150,350,600]ms, and useKeyboardAwareFocus's own
 * notes record a checkpoint running before the keyboard existed — measuring a
 * full-height viewport, computing delta=0 and never scrolling, which leaves
 * the lower field sitting under the keyboard.
 *
 * The element comes from the event because ui/input/Input.vue exposes no ref
 * to the <input> it renders.
 *
 * Called on focus rather than before it: adjust() bails out via finish() when
 * document.activeElement is not the target. The "scroll first, focus last"
 * rule in docs/keyboard.md is keypad-scoped and does not apply to a native
 * text field.
 *
 * Unverified on iOS hardware — this is the app's first native-keyboard
 * screen. See docs/keyboard.md and the spec's "known unverified" section.
 */
function onFocus(event: FocusEvent) {
  scrollFocusedInputIntoSafeArea(event.target as HTMLElement | null, { single: true })
}

function clearError() {
  error.value = null
  errorField.value = null
}

async function submit() {
  if (submitting.value) return

  const validated = validateProfile({ firstName: firstName.value, lastName: lastName.value })
  if (!validated.ok) {
    error.value = validated.error
    errorField.value = validated.field
    return
  }

  submitting.value = true
  clearError()

  // termsAccepted is only ever sent as true. Acceptance is one-way on the
  // backend, so sending false would not revoke it — the request would
  // silently do nothing.
  const result = await updateProfile({ ...validated.body, termsAccepted: true })
  submitting.value = false

  if (!result.success) {
    // This endpoint's validation 400 carries no error code — the backend
    // documents none — so i18nKeyForCode() would render the generic
    // "something went wrong" for what is usually a fixable input problem.
    // validateProfile() above should make that unreachable; this is the
    // honest fallback for when it is not.
    error.value =
      result.error.httpStatus === 400
        ? 'onboarding.submitFailed'
        : i18nKeyForCode(result.error.code)
    return
  }

  // updateProfile() does not clear meCache. Harmless today because the
  // onboarding middleware only fetches when the store is empty, but a stale
  // pre-onboarding `me` served from within the 3s TTL would bounce the user
  // straight back here.
  meCache.invalidate()

  // Navigating off `result.data` rather than `client.me`: capture() has
  // already written the store, but a 401 chain can null `me`, and the
  // returned value is unambiguous.
  await navigateTo(resolveAfterOnboarding(result.data, auth.shopExternalId, returnTo.value), {
    replace: true,
  })
}
</script>

<template>
  <section class="screen-center flex flex-col items-center justify-center gap-6">
    <header class="text-center">
      <h1 class="text-lg font-medium text-fg">{{ t('onboarding.title') }}</h1>
      <p class="mt-1 text-sm text-fg-muted">{{ t('onboarding.nameHint') }}</p>
    </header>

    <div class="flex w-full max-w-xs flex-col gap-4">
      <div>
        <Label for="onboarding-first-name" class="text-fg-muted">
          {{ t('onboarding.firstName') }}
        </Label>
        <Input
          id="onboarding-first-name"
          v-model="firstName"
          type="text"
          inputmode="text"
          autocomplete="given-name"
          enterkeyhint="next"
          :maxlength="NAME_MAX_LENGTH"
          class="mt-1"
          :class="{ 'border-danger': errorField === 'firstName' }"
          @focus="onFocus"
          @input="clearError"
        />
      </div>

      <div>
        <Label for="onboarding-last-name" class="text-fg-muted">
          {{ t('onboarding.lastName') }}
          <span class="text-fg-subtle">({{ t('onboarding.optional') }})</span>
        </Label>
        <Input
          id="onboarding-last-name"
          v-model="lastName"
          type="text"
          inputmode="text"
          autocomplete="family-name"
          enterkeyhint="done"
          :maxlength="NAME_MAX_LENGTH"
          class="mt-1"
          :class="{ 'border-danger': errorField === 'lastName' }"
          @focus="onFocus"
          @input="clearError"
        />
      </div>

      <!--
        No links in this label. /terms and /privacy are still placeholders, so
        an anchor here would send the user to "this screen is not ready yet"
        for the very documents they were asked to accept. It also sidesteps
        reka-ui's behaviour where an anchor inside a Label both navigates and
        toggles the box.
      -->
      <!--
        leading-5 is not cosmetic: it makes the first line box exactly 1.25rem,
        the same as the checkbox's size-5. With items-start the two tops are
        flush, so their centres line up on the first line and stay lined up
        when the sentence wraps — which it does in all three locales at this
        width. Label.vue's base class is leading-none, so this has to be
        stated here to win the tailwind-merge conflict.
      -->
      <div class="flex items-start gap-3">
        <Checkbox id="onboarding-terms" v-model="accepted" class="shrink-0" />
        <Label for="onboarding-terms" class="text-sm leading-5 text-fg-muted">
          {{ t('onboarding.acceptTerms') }}
        </Label>
      </div>

      <p v-if="error" class="text-center text-sm text-danger">{{ t(error) }}</p>
    </div>

    <Button class="w-full max-w-xs" :disabled="!complete || submitting" @click="submit">
      {{ t(submitLabel) }}
    </Button>
  </section>
</template>

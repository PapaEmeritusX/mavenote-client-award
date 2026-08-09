<script setup lang="ts">
import { useAppointmentsApi } from '~/composables/client/useAppointmentsApi'
import { useShopApi } from '~/composables/client/useShopApi'
import { useBookingStore } from '~/stores/booking'
import { useClientStore } from '~/stores/client'
import { formatPrice, splitDuration, totalDuration, totalPrice, NBSP } from '~/lib/booking'
import { lineTotal, selectedLines, serviceLineLabel } from '~/lib/serviceTree'
import { registerSwipeBackHandler } from '~/lib/swipeNav'
import { toWireDate, toWireTime, formatTimeOfDay, calendarDateToDate } from '~/lib/wire'
import { i18nKeyForCode } from '~/types/api/errorCodes'
import { useUnsavedWork } from '~/composables/useExitGuard'
import type { ClientAppointment, ServiceVariant } from '~/types/api/client'

/**
 * The confirmation step. `resolveClientStage` gates this path — and only this
 * path — on `phoneVerified`, so a client browses services and prices freely and
 * is asked for a phone number at the point of commitment.
 */
definePageMeta({ middleware: 'onboarding' })

const route = useRoute()
const { t, locale } = useI18n()
const { book } = useAppointmentsApi()
const { getShop } = useShopApi()
const booking = useBookingStore()
const client = useClientStore()

const shopRef = computed(() => String(route.params.shopId))

/**
 * Looked up by either key. The store caches under the canonical externalId, but
 * a client arriving straight here — a reload, or Telegram restoring the last URL
 * — has an empty booking store, so `booking.shopRef` is null and only the route
 * param identifies the shop.
 */
const shop = computed(
  () => client.shops[booking.shopRef ?? ''] ?? client.shops[shopRef.value] ?? null,
)

const loadingShop = ref(false)

/**
 * The summary is built from the shop card, so this page cannot rely on the shop
 * page having cached it. Without this, a reload rendered the "nothing selected"
 * branch even with a perfectly good selection in hand.
 */
onMounted(async () => {
  if (shop.value) return
  loadingShop.value = true
  await getShop(shopRef.value)
  loadingShop.value = false
})

const notes = ref('')
const submitting = ref(false)
const error = ref<string | null>(null)
const result = ref<ClientAppointment | null>(null)

const NOTES_MAX = 500

// The only screen in the app with real typing volume, and the only place an
// "you'll lose it" warning is honest. Everything else is re-pickable in a tap or
// re-prefilled from the server.
useUnsavedWork(() => notes.value.trim().length > 0)

/**
 * Resolve the selected ids back to variants via the cached shop card — one
 * entry per booked occurrence, in the order the client added them.
 *
 * Filtering the catalog by the selection (which is what this did) silently
 * collapses repeats: a variant booked three times resolved to one variant, and
 * the confirm screen quoted a third of the price and duration the server was
 * about to charge. Map over the selection instead, so multiplicity survives.
 */
const chosenVariants = computed<ServiceVariant[]>(() => {
  const byId = new Map<number, ServiceVariant>(
    (shop.value?.services ?? []).flatMap((s) => s.variants).map((v) => [v.variantId, v]),
  )
  return booking.selectedVariantIds
    .map((id) => byId.get(id))
    .filter((v): v is ServiceVariant => v !== undefined)
})

/**
 * The same lines the shop page listed, named the same way. The variant name
 * alone is not enough to confirm against: with option sets it reads
 * "Длинные + Вечерний", which never mentions the service being bought.
 */
const lines = computed(() => selectedLines(shop.value?.services ?? [], booking.selectedVariantIds))

const summaryPrice = computed(() => totalPrice(chosenVariants.value))
const summaryDuration = computed(() => totalDuration(chosenVariants.value))

function durationLabel(minutes: number): string {
  const split = splitDuration(minutes)
  const parts: string[] = []
  if (split.hours > 0) parts.push(`${split.hours}${NBSP}${t('booking.hoursShort')}`)
  if (split.minutes > 0 || split.hours === 0) {
    parts.push(`${split.minutes}${NBSP}${t('booking.minutesShort')}`)
  }
  return parts.join(' ')
}

const priceLabel = (value: number) => `${formatPrice(value)}${NBSP}${t('booking.currency')}`

const dateLabel = computed(() => {
  if (!booking.selectedDate) return ''
  return calendarDateToDate(booking.selectedDate).toLocaleDateString(locale.value, {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
  })
})

/**
 * A hard load or a refresh arrives with an empty store — there is nothing to
 * confirm. Send the client back to pick rather than showing an empty summary.
 */
const canConfirm = computed(() => booking.isComplete && chosenVariants.value.length > 0)

/**
 * Once the booking exists, back must not lead into the flow that made it.
 *
 * The default is `router.back()`, which from here lands on `/shop/{id}` — a
 * service picker with an empty selection, because `booking.reset()` has just
 * run. The client has already booked; offering them the form again as the way
 * out is a dead end, and the one screen they actually want is the list their
 * new appointment is on.
 *
 * Registered on the shared stack rather than by branching in the layout: the
 * condition is this page's own state, and the layout has no business knowing
 * about it. Innermost handler wins, and returning false while there is no
 * booking yet leaves the normal back behaviour completely untouched — a client
 * who changes their mind before confirming still returns to the picker.
 *
 * `replace`, so the consumed booking screen leaves history behind it; a second
 * back from `/appointments` is an app exit, which is what that route already
 * means everywhere else.
 */
const stopSwipeBack = registerSwipeBackHandler(() => {
  if (!result.value) return false
  void navigateTo('/appointments', { replace: true })
  return true
})

onUnmounted(stopSwipeBack)

async function submit() {
  if (!canConfirm.value || submitting.value || !booking.selectedDate || !booking.selectedSlot) return

  submitting.value = true
  error.value = null

  const response = await book({
    shopRef: shopRef.value,
    serviceVariantIds: booking.selectedVariantIds,
    appointmentDate: toWireDate(booking.selectedDate),
    startTime: toWireTime(booking.selectedSlot.startTime),
    notes: notes.value.trim() || null,
  })

  submitting.value = false

  if (!response.success) {
    // A slot conflict is the one error worth handling specially: the answer is
    // to go back and pick again, not to retry the same time.
    error.value =
      response.error.code === 'APPT_3_5' ? 'booking.slotTaken' : i18nKeyForCode(response.error.code)
    return
  }

  result.value = response.data
  // The selection has been consumed; leaving it would let a back-navigation
  // submit it a second time.
  booking.reset()
}
</script>

<template>
  <main class="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-10 pt-6">
    <p v-if="loadingShop" class="flex flex-1 items-center justify-center text-sm text-fg-subtle">
      {{ t('common.loading') }}
    </p>

    <!-- Booked. status distinguishes an outright booking from a request. -->
    <section v-else-if="result" class="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <h1 class="text-lg font-medium text-fg">
        {{ result.status === 'PENDING' ? t('booking.pendingSent') : t('booking.booked') }}
      </h1>
      <p v-if="result.status === 'PENDING'" class="text-sm text-fg-muted">
        {{ t('booking.pendingHint') }}
      </p>
      <p class="text-sm text-fg-muted">
        {{ t('booking.confirmationCode') }}
        <span class="font-mono tracking-wider text-fg">{{ result.confirmationCode }}</span>
      </p>
      <Button class="mt-4 w-full max-w-xs" @click="navigateTo('/appointments')">
        {{ t('booking.myBookings') }}
      </Button>
    </section>

    <template v-else-if="canConfirm">
      <h1 class="mb-5 text-xl font-medium text-fg">{{ t('booking.confirmTitle') }}</h1>

      <div class="rounded-2xl border border-border bg-surface">
        <p v-if="shop" class="border-b border-border px-4 py-3 text-fg">{{ shop.shopName }}</p>

        <ul class="space-y-2 px-4 py-3">
          <!--
            Wraps rather than truncates. This is the last screen before the
            client commits, so a name clipped mid-word is the one place it
            actually costs something.
          -->
          <li
            v-for="line in lines"
            :key="line.variantId"
            class="flex items-baseline justify-between gap-3 text-sm"
          >
            <span class="min-w-0 flex-1 break-words text-fg">
              {{ serviceLineLabel(line.serviceName, line.variantName) }}
              <!--
                The quantity rides with the name rather than sitting in its own
                column: this is the last screen before committing, and "× 3"
                next to what is being bought is harder to miss than a number
                aligned somewhere else.
              -->
              <span v-if="line.quantity > 1" class="text-fg-muted">
                &nbsp;× {{ line.quantity }}
              </span>
            </span>
            <span class="shrink-0 text-fg-muted">{{ priceLabel(lineTotal(line).price) }}</span>
          </li>
        </ul>

        <div class="border-t border-border px-4 py-3 text-sm">
          <div class="flex justify-between">
            <span class="text-fg-muted">{{ dateLabel }}</span>
            <span class="text-fg">
              {{ booking.selectedSlot ? formatTimeOfDay(booking.selectedSlot.startTime) : '' }}
            </span>
          </div>
          <div class="mt-1 flex justify-between">
            <span class="text-fg-muted">{{ durationLabel(summaryDuration) }}</span>
            <span class="font-medium text-fg">{{ priceLabel(summaryPrice) }}</span>
          </div>
        </div>
      </div>

      <p
        v-if="shop?.requireConfirmation"
        class="mt-3 text-sm text-fg-muted"
      >
        {{ t('booking.needsConfirmation') }}
      </p>

      <div class="mt-5">
        <Label for="booking-notes" class="text-fg-muted">
          {{ t('booking.notes') }}
          <span class="text-fg-subtle">({{ t('booking.notesOptional') }})</span>
        </Label>
        <Textarea
          id="booking-notes"
          v-model="notes"
          :maxlength="NOTES_MAX"
          :placeholder="t('booking.notesPlaceholder')"
          rows="3"
          class="mt-1"
        />
      </div>

      <p v-if="error" class="mt-4 text-center text-sm text-danger">{{ t(error) }}</p>

      <Button class="mt-5 w-full" :disabled="submitting" @click="submit">
        {{ t('booking.confirm') }}
      </Button>
    </template>

    <!-- Empty store: a refresh or a direct link. Nothing to confirm. -->
    <section v-else class="flex flex-1 flex-col items-center justify-center gap-4 text-center">
      <p class="text-sm text-fg-muted">{{ t('booking.nothingSelected') }}</p>
      <Button variant="secondary" @click="navigateTo(`/shop/${shopRef}`)">
        {{ t('common.back') }}
      </Button>
    </section>
  </main>
</template>

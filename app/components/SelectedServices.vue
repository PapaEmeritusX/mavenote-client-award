<script setup lang="ts">
import type { ShopService } from '~/types/api/client'
import { lineTotal, selectedLines, serviceLineLabel } from '~/lib/serviceTree'
import { formatPrice, splitDuration, NBSP } from '~/lib/booking'

/**
 * What the client has chosen so far, itemised, with the totals underneath.
 *
 * The running total alone was not enough: once a service can be booked twice
 * and variants live behind disclosures, "2 ч 15 мин · 340 000" is a number the
 * client cannot check without reopening every row. This lists the lines that
 * produced it, and lets each one be adjusted or removed where it is read.
 *
 * It is also where quantity is discoverable. The catalog rows above stay a
 * plain add/remove — a stepper on every one of sixty services is sixty controls
 * asking to be used — so the first time a client sees that the same service can
 * be booked twice is here, on the line they just added.
 */
const props = defineProps<{
  services: ShopService[]
  selectedIds: number[]
}>()

const emit = defineEmits<{
  (e: 'add', variantId: number): void
  (e: 'remove', variantId: number): void
  (e: 'clear', variantId: number): void
}>()

const { t } = useI18n()

const lines = computed(() => selectedLines(props.services, props.selectedIds))

const totalPriceValue = computed(() =>
  lines.value.reduce((sum, l) => sum + lineTotal(l).price, 0),
)
const totalDurationValue = computed(() =>
  lines.value.reduce((sum, l) => sum + lineTotal(l).durationMinutes, 0),
)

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

</script>

<template>
  <section v-if="lines.length > 0" class="mt-6">
    <div class="mb-2 flex items-baseline justify-between">
      <h2 class="text-sm font-medium text-fg-muted">{{ t('booking.selectedTitle') }}</h2>
      <!-- Bookings, not lines: three of one service is "3", the same as three services. -->
      <span class="text-sm text-fg-subtle">{{ selectedIds.length }}</span>
    </div>

    <ul class="divide-y divide-border">
      <li
        v-for="line in lines"
        :key="line.variantId"
        class="flex items-start gap-3 py-2.5"
      >
        <span class="min-w-0 flex-1">
          <span class="block break-words text-base text-fg">
            {{ serviceLineLabel(line.serviceName, line.variantName) }}
          </span>
          <!--
            The second line carries the extended duration, and the unit figures
            only when there is more than one — "45 мин" needs no "× 1", but
            "2 ч 15 мин" does need to say it is three of a 45-minute service.
          -->
          <span class="mt-0.5 block text-sm text-fg-muted">
            {{ durationLabel(lineTotal(line).durationMinutes) }}
            <template v-if="line.quantity > 1">
              · {{ line.quantity }}&nbsp;× {{ priceLabel(line.price) }}
            </template>
          </span>
        </span>

        <span class="shrink-0 pt-0.5 text-base text-fg">
          {{ priceLabel(lineTotal(line).price) }}
        </span>

        <span class="flex shrink-0 items-center gap-1 pt-0.5">
          <QuantityStepper
            :count="line.quantity"
            :label="serviceLineLabel(line.serviceName, line.variantName)"
            @increment="emit('add', line.variantId)"
            @decrement="emit('remove', line.variantId)"
          />

          <!--
            Kept alongside the stepper rather than folded into its minus: at a
            quantity of five, dropping the line should not be five taps.
          -->
          <button
            type="button"
            class="-mr-1 rounded-md p-1 text-fg-subtle transition-colors hover:text-fg"
            :aria-label="t('booking.removeService')"
            @click="emit('clear', line.variantId)"
          >
            <svg class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path
                fill-rule="evenodd"
                d="M5.3 5.3a1 1 0 0 1 1.4 0L10 8.6l3.3-3.3a1 1 0 1 1 1.4 1.4L11.4 10l3.3 3.3a1 1 0 0 1-1.4 1.4L10 11.4l-3.3 3.3a1 1 0 0 1-1.4-1.4L8.6 10 5.3 6.7a1 1 0 0 1 0-1.4Z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
        </span>
      </li>
    </ul>

    <!--
      `data-booking-summary` is a measurement hook, not styling. The shop page
      measures from this row to the bottom of the calendar to work out how far
      the page may scroll, so that scrolling the month up never carries the
      total off the screen. Renaming it silently loosens that bound — the page
      falls back to measuring the calendar alone.
    -->
    <div
      data-booking-summary
      class="mt-2 flex items-baseline justify-between border-t border-border-strong pt-3"
    >
      <span class="text-base text-fg-muted">{{ durationLabel(totalDurationValue) }}</span>
      <span class="text-base font-medium text-fg">{{ priceLabel(totalPriceValue) }}</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { MAX_PER_VARIANT } from '~/lib/booking'

/**
 * The − n + control for a service that can be booked more than once.
 *
 * It appears only once something is chosen. A stepper sitting at zero on every
 * row of a sixty-service catalog is sixty controls asking to be used; the row
 * itself adds the first one, and the stepper takes over from there.
 *
 * Deliberately not a `<button>`-inside-`<button>`: the callers' rows are
 * themselves buttons, so this is always rendered as a sibling of the row's
 * tappable area, never inside it.
 */
withDefaults(
  defineProps<{
    count: number
    /** What is being counted, for screen readers — the service or variant name. */
    label: string
    max?: number
  }>(),
  { max: MAX_PER_VARIANT },
)

const emit = defineEmits<{
  (e: 'increment'): void
  (e: 'decrement'): void
}>()

const { t } = useI18n()
</script>

<template>
  <span class="flex shrink-0 items-center gap-1">
    <button
      type="button"
      class="flex h-7 w-7 items-center justify-center rounded-md border border-border text-fg-muted transition-colors hover:text-fg"
      :aria-label="t('booking.removeOne', { name: label })"
      @click.stop="emit('decrement')"
    >
      <svg class="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path fill-rule="evenodd" d="M4 10a1 1 0 0 1 1-1h10a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Z" clip-rule="evenodd" />
      </svg>
    </button>

    <!--
      `aria-live` so a change announces itself: the buttons keep focus, so
      without it the only feedback that a tap landed is visual.
    -->
    <span
      class="min-w-6 text-center text-base tabular-nums text-fg"
      aria-live="polite"
      :aria-label="t('booking.quantityOf', { count, name: label })"
    >
      {{ count }}
    </span>

    <button
      type="button"
      class="flex h-7 w-7 items-center justify-center rounded-md border border-border text-fg-muted transition-colors hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-fg-muted"
      :aria-label="t('booking.addOne', { name: label })"
      :disabled="count >= max"
      @click.stop="emit('increment')"
    >
      <svg class="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path
          fill-rule="evenodd"
          d="M10 4a1 1 0 0 1 1 1v4h4a1 1 0 1 1 0 2h-4v4a1 1 0 1 1-2 0v-4H5a1 1 0 1 1 0-2h4V5a1 1 0 0 1 1-1Z"
          clip-rule="evenodd"
        />
      </svg>
    </button>
  </span>
</template>

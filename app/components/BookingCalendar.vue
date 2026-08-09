<script setup lang="ts">
import type { DailyAvailability } from '~/types/api/client'
import { toWireDate, type CalendarDate } from '~/lib/wire'
import { isDayBookable, periodsWithSlots, SLOT_PERIODS } from '~/lib/booking'

/**
 * Month grid for choosing a booking date.
 *
 * The day cell is rendered entirely through v-calendar's `#day-content` slot,
 * the same approach the merchant app takes — the library's default dot and
 * highlight styling assumes a light theme and cannot be re-tinted into a
 * monochrome one.
 */
const props = defineProps<{
  /** The visible month's availability. Days absent from this are unbookable. */
  days: DailyAvailability[]
  selectedDate: CalendarDate | null
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'selectDate', date: CalendarDate): void
  (e: 'monthChange', month: { year: number; month: number }): void
}>()

const { locale } = useI18n()

/** Keyed by `YYYY-MM-DD` so a v-calendar `day.id` looks up directly. */
const byDate = computed(() => {
  const map = new Map<string, DailyAvailability>()
  for (const day of props.days) map.set(toWireDate(day.date), day)
  return map
})

const selectedKey = computed(() =>
  props.selectedDate ? toWireDate(props.selectedDate) : null,
)

/**
 * Today at local midnight. Built from local components rather than an ISO
 * string for the same reason `toWireDate` is — a UTC round trip shifts the day
 * either side of the date line.
 */
const minDate = computed(() => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
})

/**
 * No max date on purpose. The backend clamps to the shop's advance-booking
 * window and simply omits days beyond it, so `isDayBookable` already disables
 * them. Hardcoding a window here (the merchant pins +6 months) would drift out
 * of sync with backend policy.
 */

const isBookable = (dayId: string) => isDayBookable(byDate.value.get(dayId))

/** Three dots: has this period any free slot? */
function dotsFor(dayId: string): boolean[] {
  const day = byDate.value.get(dayId)
  if (!day) return [false, false, false]
  const present = periodsWithSlots(day.slots)
  return SLOT_PERIODS.map((period) => present[period])
}

/**
 * While a month is loading, the availability dots twinkle instead of a spinner
 * or a line of text — the dots are already the thing the user is waiting on, so
 * animating them says "still counting" without adding chrome.
 *
 * The offsets are derived from the day number and dot index rather than
 * `Math.random()`: it must be stable across re-renders, or every reactive update
 * would restart the animation and the whole grid would flash in lockstep. The
 * two moduli are coprime with each other so neighbouring dots drift apart
 * instead of pulsing together.
 */
function twinkleStyle(dayNumber: number, dotIndex: number) {
  const seed = dayNumber * 7 + dotIndex * 13
  return {
    // Spread across ~half a second, not three. An earlier version ran delays out
    // to 2.9s with periods up to 3.4s, while a month fetch returns in 100-300ms
    // — so most dots never reached their start offset and the animation was
    // simply never seen. Phase variety still comes from a coprime modulus.
    animationDelay: `${(seed % 17) * 32}ms`,
    // Uneven periods, because equal ones re-sync the grid every cycle however
    // well the starts are staggered.
    animationDuration: `${620 + (seed % 7) * 90}ms`,
  }
}

/**
 * Minimum time the twinkle stays on screen once it starts.
 *
 * The dots are always rendered, so there is no spinner-flash to avoid — the risk
 * is the opposite: a fast response ends the state before a single cycle
 * completes, and the user sees nothing at all. Held briefly so the animation
 * reads as a beat rather than a glitch.
 */
const MIN_TWINKLE_MS = 550

const twinkling = ref(false)
let twinkleUntil = 0
let twinkleTimer: ReturnType<typeof setTimeout> | null = null

watch(
  () => props.loading,
  (isLoading) => {
    if (twinkleTimer) {
      clearTimeout(twinkleTimer)
      twinkleTimer = null
    }
    if (isLoading) {
      twinkling.value = true
      twinkleUntil = Date.now() + MIN_TWINKLE_MS
      return
    }
    const remaining = twinkleUntil - Date.now()
    if (remaining <= 0) {
      twinkling.value = false
      return
    }
    twinkleTimer = setTimeout(() => {
      twinkling.value = false
      twinkleTimer = null
    }, remaining)
  },
  { immediate: true },
)

onUnmounted(() => {
  if (twinkleTimer) clearTimeout(twinkleTimer)
})

function onDayClick(day: { id: string; date: Date }) {
  if (!isBookable(day.id)) return
  emit('selectDate', {
    year: day.date.getFullYear(),
    month: day.date.getMonth() + 1,
    day: day.date.getDate(),
  })
}

/**
 * Every `did-move` is a real navigation, so every one is forwarded.
 *
 * There used to be a guard here that swallowed the first event, on the stated
 * assumption that v-calendar also fires one on mount and that forwarding it
 * would refetch the month the parent had just loaded. That assumption is
 * wrong: `did-move` is emitted from a single place inside the library's
 * `move()`, and only when the target page differs from the current one. Mount
 * calls `refreshPages` directly and emits nothing.
 *
 * So the guard ate the user's first month change instead of a phantom mount
 * event — the parent never fetched, and the next month rendered as though the
 * shop had no free days at all. Switching again worked, because the guard was
 * spent, which is what made it look intermittent rather than broken.
 *
 * tests/components/vcalendar-contract.test.ts pins the behaviour, since the
 * fix is a deletion and a library upgrade could reintroduce the assumption.
 */
function onDidMove(pages: Array<{ year: number; month: number }>) {
  const page = pages[0]
  if (!page) return
  emit('monthChange', { year: page.year, month: page.month })
}
</script>

<template>
  <!--
    No frame. The month sits directly on the page background: it is the main
    thing on this part of the screen rather than an item in a list, so a border
    and a lighter fill only drew a box around the obvious. The overrides at the
    foot of this file already force v-calendar's own chrome transparent, so
    dropping the wrapper's fill is all it takes.
  -->
  <div class="booking-calendar">
    <VCalendar
      :locale="locale"
      :is-dark="true"
      :first-day-of-week="2"
      :min-date="minDate"
      :trim-weeks="true"
      borderless
      transparent
      @did-move="onDidMove"
    >
      <template #day-content="{ day }">
        <button
          type="button"
          class="day-cell"
          :class="{
            'day-selected': selectedKey === day.id,
            'day-disabled': !loading && !isBookable(day.id),
          }"
          :disabled="loading || !isBookable(day.id)"
          @click="onDayClick(day)"
        >
          <span class="day-label">{{ day.day }}</span>
          <span class="day-dots" aria-hidden="true">
            <span
              v-for="(hasSlots, i) in dotsFor(day.id)"
              :key="i"
              class="day-dot"
              :class="twinkling ? 'is-twinkling' : hasSlots ? 'bg-fg' : 'bg-fg-subtle/40'"
              :style="twinkling ? twinkleStyle(day.day, i) : undefined"
            />
          </span>
        </button>
      </template>
    </VCalendar>
  </div>
</template>

<style scoped>
.day-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 100%;
  min-height: 40px;
  border-radius: 10px;
  color: var(--color-fg);
  transition: background-color 120ms ease;
}

/*
 * Hover is gated behind a real pointer. On iOS a tap leaves :hover stuck on the
 * element until something else is tapped, and this rule is (0,3,0) against
 * .day-selected's (0,1,0) — so the just-selected day kept the grey hover
 * background and only turned white on the next touch elsewhere. That was the
 * "selection lights up a beat late" behaviour.
 */
@media (hover: hover) and (pointer: fine) {
  .day-cell:not(.day-disabled):hover {
    background-color: var(--color-surface-raised);
  }
}

/* Compounded so it also outranks the hover rule above on a hovering device. */
.day-cell.day-selected {
  background-color: var(--color-action);
  color: var(--color-action-fg);
}

/* Matches the merchant's treatment: muted AND struck through, so a closed day
   reads as deliberately unavailable rather than merely unstyled. */
.day-disabled {
  opacity: 0.3;
  pointer-events: none;
}

.day-disabled .day-label {
  text-decoration: line-through;
}

.day-label {
  font-size: 0.875rem;
  line-height: 1;
}

.day-dots {
  display: flex;
  gap: 2px;
  height: 4px;
}

.day-dot {
  width: 4px;
  height: 4px;
  border-radius: 9999px;
}

/* Loading state: the dots the user is waiting on twinkle, rather than a spinner
   or a line of text sitting under the grid. Offsets come from twinkleStyle(). */
.day-dot.is-twinkling {
  background-color: var(--color-fg);
  animation-name: twinkle;
  animation-iteration-count: infinite;
  animation-timing-function: ease-out;
}

/*
 * A narrow flash, not a pulse. The dot sits dim for ~90% of its cycle and peaks
 * only briefly, so across the grid a handful are lit at any moment rather than
 * all of them — that short duty cycle is what reads as sparkling rather than
 * everything glowing together.
 */
@keyframes twinkle {
  0%,
  84%,
  100% {
    opacity: 0.1;
    transform: scale(0.7);
  }
  90% {
    opacity: 0.85;
    transform: scale(1.25);
  }
  94% {
    opacity: 0.35;
    transform: scale(0.95);
  }
}

@media (prefers-reduced-motion: reduce) {
  .day-dot.is-twinkling {
    animation: none;
    opacity: 0.4;
  }
}

/* A selected day inverts to a light background, so its dots must invert too or
   they vanish against it. */
.day-selected .day-dot {
  background-color: var(--color-action-fg) !important;
  opacity: 0.5;
}
</style>

<style>
/* v-calendar ships its own light-theme chrome. These reach into it, so they
   cannot be scoped. Kept minimal and prefixed by the wrapper class. */
.booking-calendar .vc-container {
  --vc-bg: transparent;
  background-color: transparent;
  border: none;
  width: 100%;
  font-family: inherit;
}

.booking-calendar .vc-header,
.booking-calendar .vc-weekday {
  color: var(--color-fg-muted);
}

.booking-calendar .vc-arrow {
  color: var(--color-fg);
}

.booking-calendar .vc-arrow:hover {
  background-color: var(--color-surface-raised);
}
</style>

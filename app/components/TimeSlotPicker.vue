<script setup lang="ts">
import { Info } from 'lucide-vue-next'
import type { Slot } from '~/types/api/client'
import { bucketSlotsByPeriod, hasSuggestions, suggestedSlots, SLOT_PERIODS } from '~/lib/booking'
import { formatTimeOfDay } from '~/lib/wire'

/**
 * The chosen day's free times, grouped morning / day / evening.
 *
 * Suggested times lead. Booking one leaves no unsellable sliver in the shop's
 * day — the backend measures that against the shop's own shortest service — so
 * offering them first is what keeps a master's day from fragmenting. Nothing is
 * hidden: the full list is one tap away, and a slot that isn't recommended is
 * still perfectly bookable.
 *
 * Rendered on the same screen as the calendar rather than in a sheet, since the
 * slots are already in memory from the month request.
 */
const props = defineProps<{
  slots: Slot[]
  selected: Slot | null
}>()

const emit = defineEmits<{ (e: 'select', slot: Slot): void }>()

const { t } = useI18n()

/** Off by default: suggestions first, full list on request. */
const showAll = ref(false)

/** The ⓘ popover. Closed on every change of list, so it never outlives its badge. */
const infoOpen = ref(false)
watch(showAll, () => (infoOpen.value = false))

/** False when the backend ranked nothing — then there is only one list. */
const canSuggest = computed(() => hasSuggestions(props.slots))

const visibleSlots = computed(() =>
  showAll.value || !canSuggest.value
    ? props.slots.filter((slot) => slot.available)
    : suggestedSlots(props.slots),
)

const grouped = computed(() => bucketSlotsByPeriod(visibleSlots.value))

/** Only render a period that has something in it. */
const periods = computed(() =>
  SLOT_PERIODS.filter((period) => grouped.value[period].length > 0),
)

const isSelected = (slot: Slot) =>
  props.selected !== null &&
  props.selected.startTime.hour === slot.startTime.hour &&
  props.selected.startTime.minute === slot.startTime.minute

/*
 * The full list is deliberately unmarked.
 *
 * An earlier version put a dot on the recommended times here. Two problems: a
 * bare dot beside a time reads just as easily as "busy" or "taken" as it does
 * "helpful", and by the time someone opens this list they have explicitly opted
 * out of the suggestion — re-marking it argues with a choice they just made,
 * which is a good way to make the unmarked times look like the interesting ones.
 *
 * The suggested view does the persuading. This one just lists what is free.
 */
</script>

<template>
  <div>
    <!--
      Title and badge share one row, and the explanation hides behind the ⓘ.

      Both are about the page holding still. The badge used to be a two-line
      block above the times, so it appeared and vanished as the list was toggled
      and everything below it jumped; on one row with the heading, the row's
      height comes from the heading and nothing moves. The hint is a sentence you
      need once — standing permanently above every list it was only clutter after
      the first read.

      The heading lives here rather than in the page, unlike the other sections',
      because it has to share this row with the badge. Outside the empty/loaded
      branches, so a day with nothing free still says what it is a day of.
    -->
    <div class="mb-3 flex items-center justify-between gap-3">
        <h2 class="text-sm font-medium text-fg-muted">{{ t('booking.chooseTime') }}</h2>

        <div v-if="canSuggest && !showAll" class="relative z-30 flex items-center gap-1.5">
          <SmartFlowMark :size="15" />
          <span class="text-sm font-medium text-fg">{{ t('booking.suggested') }}</span>
          <button
            type="button"
            class="text-fg-subtle transition-colors active:text-fg
                   [@media(hover:hover)and(pointer:fine)]:hover:text-fg"
            :aria-label="t('booking.aboutSuggested')"
            :aria-expanded="infoOpen"
            @click="infoOpen = !infoOpen"
          >
            <Info :size="15" aria-hidden="true" />
          </button>

          <!--
            Floated, not inserted: an inline expansion would push the times down
            and undo the point of moving the badge up here. The backdrop is what
            makes a second tap anywhere dismiss it.
          -->
          <template v-if="infoOpen">
            <div class="fixed inset-0 z-10" @click="infoOpen = false" />
            <p
              class="absolute right-0 top-full z-20 mt-2 w-60 rounded-xl border border-border
                     bg-surface-raised p-3 text-xs leading-snug text-fg-muted shadow-lg"
              role="status"
            >
              {{ t('booking.suggestedHint') }}
            </p>
          </template>
        </div>
      </div>

      <p v-if="visibleSlots.length === 0" class="py-6 text-center text-sm text-fg-muted">
        {{ t('booking.noSlotsThatDay') }}
      </p>

      <div v-else class="space-y-4">
        <section v-for="period in periods" :key="period">
          <h3 class="mb-2 text-xs font-medium uppercase tracking-wide text-fg-subtle">
            {{ t(`booking.${period}`) }}
          </h3>
          <div class="grid grid-cols-4 gap-2">
            <button
              v-for="slot in grouped[period]"
              :key="`${slot.startTime.hour}:${slot.startTime.minute}`"
              type="button"
              class="rounded-lg border px-2 py-2 text-sm transition-colors"
              :class="
                isSelected(slot)
                  ? 'border-action bg-action text-action-fg'
                  : 'border-border text-fg [@media(hover:hover)and(pointer:fine)]:hover:bg-surface-raised'
              "
              @click="emit('select', slot)"
            >
              {{ formatTimeOfDay(slot.startTime) }}
            </button>
          </div>
        </section>
      </div>

      <!--
        A real control, not an underlined word.

        This was a text link the colour of the muted body copy, which made the
        full list feel like fine print rather than the equal choice it is —
        someone who does not want the suggested times has to be able to see the
        way out. Bordered, full width and at body size now, so it reads as the
        second option rather than a footnote.

        Going back carries the mark, so the named feature is what you return to
        rather than an unlabelled "suggested".
      -->
      <button
        v-if="canSuggest && visibleSlots.length > 0"
        type="button"
        class="mt-5 flex w-full items-center justify-center gap-1.5 rounded-xl border
               border-border-strong px-4 py-2.5 text-sm font-medium text-fg
               transition-colors active:bg-surface-raised
               [@media(hover:hover)and(pointer:fine)]:hover:bg-surface-raised"
        @click="showAll = !showAll"
      >
        <SmartFlowMark v-if="showAll" :size="16" />
        {{ showAll ? t('booking.showSuggested') : t('booking.showAll') }}
      </button>
  </div>
</template>

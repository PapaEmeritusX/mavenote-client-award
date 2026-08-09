<script setup lang="ts">
import type { AvailabilityMonth, ClientAppointment, Slot } from '~/types/api/client'
import type { CalendarDate, TimeOfDay } from '~/lib/wire'
import { useAvailabilityApi } from '~/composables/client/useAvailabilityApi'
import { useAppointmentsApi } from '~/composables/client/useAppointmentsApi'
import { toWireDate, toWireTime, formatTimeOfDay } from '~/lib/wire'
import { i18nKeyForCode } from '~/types/api/errorCodes'

/**
 * Pick a new time for an existing appointment.
 *
 * Takes the appointment object rather than an id, because there is no
 * single-appointment endpoint — the doc is explicit that a detail view must
 * resolve its object from the list.
 */
const props = defineProps<{ appointment: ClientAppointment }>()

const emit = defineEmits<{
  (e: 'done', updated: ClientAppointment): void
  (e: 'close'): void
}>()

const { t } = useI18n()
const { searchSlots } = useAvailabilityApi()
const { reschedule } = useAppointmentsApi()

const availability = ref<AvailabilityMonth | null>(null)
const selectedDate = ref<CalendarDate | null>(null)
const selectedSlot = ref<Slot | null>(null)
const loading = ref(false)
const submitting = ref(false)
const error = ref<string | null>(null)

const visibleMonth = ref({
  year: props.appointment.date.year,
  month: props.appointment.date.month,
})

const currentDateKey = toWireDate(props.appointment.date)
const currentTimeLabel = formatTimeOfDay(props.appointment.startTime)

async function load() {
  loading.value = true
  const result = await searchSlots({
    shopRef: props.appointment.shopExternalId,
    year: visibleMonth.value.year,
    month: visibleMonth.value.month,
    /**
     * Naming the appointment, not its variants. The server then excludes this
     * booking's own reservation from the answer and sizes slots from its frozen
     * contract snapshot.
     *
     * Both matter. Without the exclusion the appointment blocked the very
     * window it sat on, so a three-hour booking could not be moved by an hour —
     * the search called it taken while `reschedule` would have accepted it.
     * And sizing from the snapshot rather than the live catalog is what keeps
     * the two agreeing after a shop re-times a service.
     *
     * `serviceVariantIds` is ignored on this path, so the request type makes
     * sending both a type error rather than a field that looks meaningful.
     */
    rescheduleAppointmentId: props.appointment.appointmentId,
  })
  loading.value = false

  if (!result.success) {
    // `APPT_2_1` (variant deleted since booking) is no longer reachable here:
    // this search never touches the live catalog. `APPT_3_1` now is — it means
    // the appointment is not the caller's, or belongs to a different shop than
    // `shopRef`, which the server fails loudly on rather than silently
    // excluding nothing.
    error.value = i18nKeyForCode(result.error.code)
    return
  }
  error.value = null
  availability.value = result.data
}

const days = computed(() => availability.value?.days ?? [])

/**
 * Every slot the server offers, the current one included.
 *
 * This used to filter the appointment's own time out, because the search
 * counted its reservation as a conflict and returned it as taken — hiding it
 * was the only way not to show a client their own booking as unavailable. The
 * search now excludes that reservation, so the time comes back genuinely
 * available and the filter would remove a real option. Same for the small
 * moves either side of it that used to be missing entirely.
 *
 * It is still marked as the current one below. That is presentation — showing
 * where the client is moving from — not a correction of the data.
 */
const slotsForSelectedDay = computed(() => {
  if (!selectedDate.value) return []
  const key = toWireDate(selectedDate.value)
  return days.value.find((d) => toWireDate(d.date) === key)?.slots ?? []
})

/**
 * The slot the appointment already occupies.
 *
 * Worth knowing now that it is no longer hidden: it is offered like any other
 * time, and confirming it would spend one of a capped number of reschedules to
 * move the booking to where it already is. So it is refused rather than sent —
 * `reschedulesRemaining` is a budget the client cannot get back.
 */
function isCurrentSlot(slot: { startTime: TimeOfDay } | null): boolean {
  if (!slot || !selectedDate.value || toWireDate(selectedDate.value) !== currentDateKey) return false
  return (
    slot.startTime.hour === props.appointment.startTime.hour &&
    slot.startTime.minute === props.appointment.startTime.minute
  )
}

const selectedIsCurrent = computed(() => isCurrentSlot(selectedSlot.value))

const showingCurrentDay = computed(
  () => selectedDate.value !== null && toWireDate(selectedDate.value) === currentDateKey,
)

function onMonthChange(month: { year: number; month: number }) {
  visibleMonth.value = month
  selectedDate.value = null
  selectedSlot.value = null
  void load()
}

function onSelectDate(date: CalendarDate) {
  selectedDate.value = date
  selectedSlot.value = null
}

async function submit() {
  if (!selectedDate.value || !selectedSlot.value || submitting.value) return
  // Nothing to move. Guarded here as well as on the button, since the button is
  // not the only way this can be reached.
  if (selectedIsCurrent.value) return

  submitting.value = true
  error.value = null

  const result = await reschedule(props.appointment.appointmentId, {
    newDate: toWireDate(selectedDate.value),
    newStartTime: toWireTime(selectedSlot.value.startTime),
  })

  submitting.value = false

  if (!result.success) {
    const code = result.error.code
    // These two have a specific answer; everything else falls through to the
    // shared code map, which names the actual reason.
    if (code === 'CLNB_4_7') error.value = 'appointments.pendingNoReschedule'
    // CLNB_4_3 is "the reschedule deadline has passed" — more use than a
    // generic "refresh the list", now that the button is always offered.
    else if (code === 'APPT_3_5') error.value = 'booking.slotTaken'
    else error.value = i18nKeyForCode(code)
    // The picker is now stale either way — a conflicting slot has just been
    // taken, or a deadline moved.
    void load()
    return
  }

  // Status matters: in a require-confirmation shop a successful move sends the
  // booking back to PENDING, and the caller shows that rather than assuming it
  // is still confirmed.
  emit('done', result.data)
}

onMounted(load)
</script>

<template>
  <section class="fixed inset-0 z-50 flex flex-col overflow-hidden bg-bg">
    <!--
      The same paper as the appointment dialogs and the shop drawer. Outside the
      scrolling region, so it stays put while the calendar moves over it. No
      rounded corners here on purpose: this one is a full screen, not a card, and
      rounding its edges would only round them against the phone's own bezel.
    -->
    <ShopWatermark :text="appointment.shopName" />

    <header
      class="relative flex items-center justify-between px-4 pb-3"
      :style="{ paddingTop: 'calc(0.75rem + var(--tg-top-offset, 0px))' }"
    >
      <h2 class="text-lg font-medium text-fg">{{ t('appointments.rescheduleTitle') }}</h2>
      <Button variant="ghost" size="sm" @click="emit('close')">{{ t('common.close') }}</Button>
    </header>

    <div class="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
      <p class="mb-3 text-sm text-fg-muted">
        {{ t('appointments.currentTime') }}:
        <span class="text-fg">{{ currentTimeLabel }}</span>
      </p>

      <BookingCalendar
        :days="days"
        :selected-date="selectedDate"
        :loading="loading"
        @select-date="onSelectDate"
        @month-change="onMonthChange"
      />

      <section v-if="selectedDate" class="mt-6">
        <!--
          No heading here: TimeSlotPicker renders its own now, because it has to
          share that row with the Smart Flow badge. Repeating it gave this sheet
          the same words twice.

          On the appointment's own day its current time is now among these —
          the search excludes this booking's own reservation, so it comes back
          available rather than taken. Choosing it is refused below rather than
          hidden here, so the client can see where they are moving from.
        -->
        <TimeSlotPicker
          :slots="slotsForSelectedDay"
          :selected="selectedSlot"
          @select="selectedSlot = $event"
        />
        <p v-if="showingCurrentDay" class="mt-2 text-xs text-fg-subtle">
          {{ t('appointments.currentTime') }} — {{ currentTimeLabel }}
        </p>
      </section>

      <p v-if="error" class="mt-4 text-center text-sm text-danger">{{ t(error) }}</p>
    </div>

    <div
      class="px-4 pt-2"
      :style="{ paddingBottom: 'calc(1rem + var(--tg-safe-area-inset-bottom, 0px))' }"
    >
      <p v-if="selectedIsCurrent" class="mb-2 text-center text-sm text-fg-muted">
        {{ t('appointments.alreadyAtThisTime') }}
      </p>

      <Button
        class="w-full"
        :disabled="!selectedSlot || selectedIsCurrent || submitting"
        @click="submit"
      >
        {{ t('appointments.reschedule') }}
      </Button>
    </div>
  </section>
</template>

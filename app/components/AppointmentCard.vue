<script setup lang="ts">
import type { ClientAppointment } from '~/types/api/client'
import type { AppointmentServiceGroup, BlockedReason } from '~/lib/appointments'
import {
  displayStatus,
  groupedServices,
  toneOf,
  showsCancellationReason,
  isLive,
  hasOpenActions,
  rescheduleBlockedReason,
  cancelBlockedReason,
  wasModified,
} from '~/lib/appointments'
import { formatPrice, splitDuration, NBSP } from '~/lib/booking'
import { formatTimeOfDay, calendarDateToDate } from '~/lib/wire'
import { formatShopCode } from '~/lib/shopCode'

/**
 * One appointment. The same shape comes back from book, cancel, reschedule and
 * the list, so this renders all four.
 *
 * Collapsed it is a feed row and nothing more. Opening it reveals the per-service
 * breakdown, the timestamps, and the actions — each action as a button when the
 * server still allows it, and as a line of text saying why when it does not.
 */
const props = defineProps<{ appointment: ClientAppointment }>()

const emit = defineEmits<{
  (e: 'cancel', appointment: ClientAppointment): void
  (e: 'reschedule', appointment: ClientAppointment): void
  (e: 'openShop', appointment: ClientAppointment): void
}>()

const { t, locale } = useI18n()

/** One entry per distinct booked service, carrying how many of it there are. */
const services = computed(() => groupedServices(props.appointment))

const shown = computed(() => displayStatus(props.appointment.status))
const tone = computed(() => toneOf(props.appointment.status))

const dateLabel = computed(() =>
  calendarDateToDate(props.appointment.date).toLocaleDateString(locale.value, {
    day: 'numeric',
    month: 'long',
    weekday: 'short',
  }),
)

const priceLabel = computed(
  () => `${formatPrice(props.appointment.totalPrice)}${NBSP}${t('booking.currency')}`,
)

const durationLabel = computed(() => {
  const split = splitDuration(props.appointment.totalDurationMinutes)
  const parts: string[] = []
  if (split.hours > 0) parts.push(`${split.hours}${NBSP}${t('booking.hoursShort')}`)
  if (split.minutes > 0 || split.hours === 0) {
    parts.push(`${split.minutes}${NBSP}${t('booking.minutesShort')}`)
  }
  return parts.join(' ')
})

/**
 * Collapsed, a service name is truncated to one line — a card in a list has to
 * stay a fixed, scannable height. Expanded, it wraps in full, which is the
 * whole point: shops write names like "Стрижка: Классическая + борода" and the
 * client cannot confirm what they booked from the first thirty characters.
 */
const expanded = ref(false)

/**
 * Per-service duration and price, shown only once there is room for them, and
 * extended by the line's quantity — that is what the client was charged. The
 * unit figures are recoverable from the "× n" beside the name.
 */
function serviceMeta(service: AppointmentServiceGroup): string {
  const split = splitDuration(service.durationMinutes * service.quantity)
  const duration =
    split.hours > 0
      ? `${split.hours}${NBSP}${t('booking.hoursShort')} ${split.minutes}${NBSP}${t('booking.minutesShort')}`
      : `${split.minutes}${NBSP}${t('booking.minutesShort')}`
  return `${duration} · ${formatPrice(service.price * service.quantity)}${NBSP}${t('booking.currency')}`
}

/**
 * Rendered in the salon's wall clock exactly as sent. `timezone` names the
 * zone and the server evaluates its deadlines there; passing these through a
 * Date would resolve them against the device instead — invisible at home and
 * wrong for a travelling client.
 */
function stamp(at: { date: { year: number; month: number; day: number }; time: { hour: number; minute: number } }): string {
  const day = calendarDateToDate(at.date).toLocaleDateString(locale.value, {
    day: 'numeric',
    month: 'long',
  })
  return `${day}, ${formatTimeOfDay(at.time)}`
}

function explain(reason: BlockedReason): string {
  return t(`appointments.${reason.kind}`, { when: 'at' in reason ? stamp(reason.at) : '' })
}

/**
 * Why each refused action is refused, as standing text.
 *
 * These used to be revealed by tapping a dimmed button, which only worked
 * because the buttons were always on screen. Now that the actions live inside
 * the expanded card, opening one IS the deliberate act — so the answer is simply
 * printed rather than hidden behind a second tap on a control that looks dead.
 *
 * A refused action gets a line here instead of a greyed button: a button that
 * cannot be pressed is worse than no button, and the line says more than the
 * button did.
 */
const refusals = computed(() => {
  const out: string[] = []
  const noReschedule = rescheduleBlockedReason(props.appointment)
  const noCancel = cancelBlockedReason(props.appointment)
  if (noReschedule) out.push(explain(noReschedule))
  if (noCancel) out.push(explain(noCancel))
  return out
})

/**
 * Actions belong to the open card only. Collapsed, the list stays a clean feed;
 * `isLive` still gates it, so a completed or cancelled booking opens to its
 * details and nothing else.
 */
const showsActions = computed(() => expanded.value && isLive(props.appointment.status))
</script>

<template>
  <!--
    A feed row, not a card. No border, no fill, no rounding: the separator
    between rows is the list's `divide-y`, so this element draws nothing of its
    own and sits directly on the page.

    It owns its horizontal padding rather than inheriting the page's, which is
    what lets the list pull itself out with `-mx-4` and run the hairlines edge to
    edge while the text stays aligned with everything above it.
  -->
  <article class="px-4 py-4" :class="tone === 'closed' ? 'opacity-60' : ''">
    <header class="flex items-start justify-between gap-3">
      <!--
        The shop name opens the choice between booking there again and looking
        the salon up; the page above owns both. `shopExternalId` is a valid
        shopRef on its own, so neither needs anything remembered from here.

        Dotted rather than solid, and boxed rather than underlined: a solid
        border read as a primary action on a card whose real actions are the
        buttons below, and a bare underline was invisible enough that the name
        did not look tappable at all. Dots say "there is more here" without
        competing.

        Drawn by DottedBorder rather than by `border-style: dotted`, which paints
        a square on WebKit with no way in CSS to ask for a round one. It also
        rounds properly: the dots are walked around the corner radius rather
        than stopping at four straight edges.

        Sized to the name, not to the row. A box stretched across the whole
        header reads as a banner over the card rather than as the salon's name
        being the tappable thing. `min-w-0` still lets it shrink and truncate
        when the name is long enough to need it.

        `items-start` on the header instead of `items-baseline`, because a boxed
        name no longer shares a baseline with the status text beside it.
      -->
      <button
        type="button"
        class="relative min-w-0 max-w-full rounded-2xl px-3 py-1.5 text-left text-fg
               transition-colors active:bg-surface-raised
               [@media(hover:hover)and(pointer:fine)]:hover:bg-surface-raised"
        :title="t('appointments.bookHere')"
        @click="emit('openShop', appointment)"
      >
        <DottedBorder />
        <span class="block" :class="expanded ? 'break-words' : 'truncate'">
          {{ appointment.shopName }}
        </span>
      </button>
      <span
        class="shrink-0 text-xs"
        :class="tone === 'waiting' ? 'text-fg' : 'text-fg-subtle'"
      >
        {{ t(`appointment.status.${shown}`) }}
      </span>
    </header>

    <p v-if="appointment.shopPublicCode" class="pt-0.5 font-mono text-xs tracking-wider text-fg-subtle">
      {{ formatShopCode(appointment.shopPublicCode) }}
    </p>

    <!--
      A div with an explicit role rather than a <button>, because the region it
      covers contains a <ul> and <dl> — flow content, which a <button> may not
      hold. The header's shop-name button and the actions below sit outside it,
      so neither has to stop propagation to avoid toggling the card.
    -->
    <div
      role="button"
      tabindex="0"
      :aria-expanded="expanded"
      :aria-label="t(expanded ? 'appointments.hideDetails' : 'appointments.showDetails')"
      class="w-full cursor-pointer text-left"
      @click="expanded = !expanded"
      @keydown.enter.prevent="expanded = !expanded"
      @keydown.space.prevent="expanded = !expanded"
    >
      <!--
        When the appointment is — the one fact the row exists to carry, so it is
        the brightest thing on it. The date used to be fg-muted while only the
        time was fg, which split the single fact "14:30 · 30 июля, чт" across two
        weights and left the date reading as an aside.
      -->
      <p class="pt-1 text-base font-medium text-fg">
        {{ formatTimeOfDay(appointment.startTime) }} · {{ dateLabel }}
      </p>

      <!--
        What was booked, at reading size. These were 14px in fg-muted with their
        duration and price at 12px in fg-subtle — and fg-subtle on black is
        about 3.6:1, under the 4.5:1 normal text is meant to clear, so the line
        naming what you are paying for was the hardest thing on the card to
        read. The names take full contrast and the meta moves up a step; the
        appointment's own line still leads on weight rather than on being the
        only legible thing.
      -->
      <ul class="space-y-1.5 pt-3">
        <!--
          Grouped, not one row per contract. The server sends `services[]` one
          entry per contract, so a service booked three times arrives three
          times; listing it verbatim reads as three separate purchases and gives
          this `v-for` the same `variantId` three times over. `groupedServices`
          collapses them and the key carries the whole snapshot.
        -->
        <li
          v-for="service in services"
          :key="`${service.variantId} ${service.variantName} ${service.price} ${service.durationMinutes}`"
          class="text-base"
          :class="expanded ? '' : 'flex items-baseline justify-between gap-3'"
        >
          <!--
            No line break between the name and its "× n": Vue turns template
            whitespace into a real space, so laying this out over three lines
            renders "Стрижка  × 3" with a gap before the non-breaking one that
            is meant to be the only separator.
          -->
          <span
            class="text-fg"
            :class="expanded ? 'block break-words' : 'min-w-0 flex-1 truncate'"
          >{{ service.variantName }}<span
            v-if="service.quantity > 1"
            class="text-fg-muted"
          >&nbsp;× {{ service.quantity }}</span></span>
          <span v-if="expanded" class="block pt-0.5 text-sm text-fg-muted">
            {{ serviceMeta(service) }}
          </span>
        </li>
      </ul>

      <!-- Everything the appointment carries that the collapsed card has no room for. -->
      <dl v-if="expanded" class="space-y-2 pt-3 text-sm">
        <!--
          First, because it is the one thing on this card the client opened it
          to read out at the salon. Monospaced and tracked so it can be read a
          character at a time — the codes mix digits with letters, and S/5 and
          0/O are the pairs that get misheard.

          Not `select-all`, tempting as it is: this list sits inside the
          tap-to-collapse region, so touching the code would shut the card. The
          alternative is a stopPropagation island, which is exactly what the
          rest of this component avoids by keeping such things outside instead.
        -->
        <div v-if="appointment.confirmationCode">
          <dt class="text-xs text-fg-subtle">{{ t('booking.confirmationCode') }}</dt>
          <dd class="font-mono tracking-wider text-fg">{{ appointment.confirmationCode }}</dd>
        </div>
        <!--
          The client's own words, so they are set as prose: full contrast, the
          same size as the services, and loosened leading because this is the
          one field on the card that can run to several lines. It was 14px in
          fg-muted, which read as a system caption about the booking rather than
          the sentence the client wrote for the salon.
        -->
        <div v-if="appointment.notes">
          <dt class="text-xs text-fg-subtle">{{ t('booking.notes') }}</dt>
          <dd class="break-words text-base leading-relaxed text-fg">{{ appointment.notes }}</dd>
        </div>
        <!--
          The two timestamps are the quietest thing on the card, deliberately.
          `stamp()` renders them in exactly the shape the appointment's own line
          uses — "27 июля, 14:30" — and they used to carry its colour and size
          too, so a client scanning an open card could read when they booked as
          when they are due. Nothing distinguished them but a label. Held at the
          same weight as their own labels now: still there to be read, no longer
          able to be mistaken for the appointment.
        -->
        <div v-if="appointment.createdAt">
          <dt class="text-xs text-fg-subtle">{{ t('appointments.bookedOn') }}</dt>
          <dd class="text-xs text-fg-subtle">{{ stamp(appointment.createdAt) }}</dd>
        </div>
        <!--
          Only when something actually happened. `updatedAt === createdAt` is
          the API's only "untouched" signal, so echoing the same stamp twice
          would invent an edit that never occurred.
        -->
        <div v-if="wasModified(appointment) && appointment.updatedAt">
          <dt class="text-xs text-fg-subtle">{{ t('appointments.editedOn') }}</dt>
          <dd class="text-xs text-fg-subtle">{{ stamp(appointment.updatedAt) }}</dd>
        </div>
      </dl>

      <div class="flex items-baseline justify-between pt-2 text-sm">
        <!-- Muted rather than subtle: the total sits opposite the price and was
             failing the same contrast floor as the per-service meta above. -->
        <span class="text-fg-muted">{{ durationLabel }}</span>
        <div class="flex items-baseline gap-2">
          <span class="font-medium text-fg">{{ priceLabel }}</span>
          <!-- The only hint that the card opens; rotates to point the way back. -->
          <svg
            class="size-3.5 shrink-0 self-center text-fg-subtle transition-transform duration-200"
            :class="expanded ? 'rotate-180' : ''"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </div>
      </div>
    </div>

    <!--
      Only cancellations carry a reason, and only when one was given. Set off by
      space rather than a rule: an internal hairline here would read as a row
      boundary and cut the card in two.
    -->
    <p v-if="showsCancellationReason(appointment)" class="pt-2 text-xs text-fg-subtle">
      {{ t('appointments.reasonLabel') }}: {{ appointment.cancellationReason }}
    </p>

    <!--
      Only while open, and a sibling of the toggle rather than inside it — so a
      tap on Cancel cannot also collapse the card out from under the dialog it
      just opened.
    -->
    <div v-if="showsActions" class="pt-3">
      <div v-if="hasOpenActions(appointment)" class="flex gap-2">
        <Button
          v-if="appointment.canReschedule"
          variant="outline"
          size="sm"
          class="flex-1"
          @click="emit('reschedule', appointment)"
        >
          {{ t('appointments.reschedule') }}
        </Button>
        <Button
          v-if="appointment.canCancel"
          variant="ghost"
          size="sm"
          class="flex-1"
          @click="emit('cancel', appointment)"
        >
          {{ t('appointments.cancel') }}
        </Button>
      </div>

      <!-- One line per refused action, saying why rather than showing a dead button. -->
      <ul v-if="refusals.length" class="space-y-1" :class="hasOpenActions(appointment) ? 'pt-2' : ''">
        <li v-for="note in refusals" :key="note" class="text-xs text-fg-subtle">{{ note }}</li>
      </ul>
    </div>
  </article>
</template>

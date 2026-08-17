<script setup lang="ts">
import type { AppointmentScope, ClientAppointment } from '~/types/api/client'
import { useAppointmentsApi } from '~/composables/client/useAppointmentsApi'
import { useClientStore } from '~/stores/client'
import { i18nKeyForCode } from '~/types/api/errorCodes'
import { ArrowUp } from 'lucide-vue-next'
import { usePullToRefresh } from '~/composables/usePullToRefresh'
import { useHorizontalSwipe } from '~/composables/useHorizontalSwipe'
import { useUnsavedWork } from '~/composables/useExitGuard'
import { registerSwipeBackHandler } from '~/lib/swipeNav'

definePageMeta({ middleware: 'onboarding' })

const { t } = useI18n()
const { list, cancel } = useAppointmentsApi()
const client = useClientStore()

const scope = ref<AppointmentScope>('upcoming')
const items = ref<ClientAppointment[]>([])
const loading = ref(true)
const error = ref<string | null>(null)

/** The card being cancelled, and the reason being typed for it. */
const cancelling = ref<ClientAppointment | null>(null)
const cancelReason = ref('')
const cancelBusy = ref(false)

/** The card being rescheduled. Held as an object, not an id — see the sheet. */
const rescheduling = ref<ClientAppointment | null>(null)

/**
 * The shop a new booking is being started at, awaiting confirmation.
 *
 * The shop name sits in the middle of a row whose whole surface is tappable to
 * expand it, so the tap that leaves for another screen is a neighbour of the
 * tap that opens the details — and it leaves this list entirely. Asking first
 * costs one tap and makes that difference visible.
 */
const bookingAt = ref<ClientAppointment | null>(null)

const REASON_MAX = 500

// A half-typed cancellation reason is worth keeping; the list behind it is not.
useUnsavedWork(() => cancelling.value !== null && cancelReason.value.trim().length > 0)

/**
 * An unverified phone yields an empty page rather than an error, so an empty
 * list on its own is ambiguous. Checking `me` tells the two apart and lets the
 * screen offer the fix instead of implying the client has no bookings.
 */
const needsPhone = computed(() => client.me !== null && !client.phoneVerified)

/**
 * `silent` keeps the current cards on screen while refetching. A pull-to-refresh
 * that blanks the list to "Loading…" throws away the thing the user was looking
 * at to tell them it is being fetched again — the pull indicator already says so.
 */
async function load(silent = false) {
  // An unverified phone has nothing to list — the endpoint is documented to
  // return an empty page for them, and returns a 500 in practice — and the
  // template answers that case with `needsPhone` rather than with cards. This
  // guard used to live on the splash, which probed this endpoint to decide
  // where to send people; now that every client without a deep link lands
  // here, it has to live where the request is actually made. Without it a new
  // client's first screen is the verify-phone prompt with a red error above it.
  if (needsPhone.value) {
    loading.value = false
    return
  }

  if (!silent) loading.value = true
  error.value = null
  const result = await list(scope.value)
  loading.value = false

  if (!result.success) {
    error.value = i18nKeyForCode(result.error.code)
    return
  }
  items.value = result.data.content
}

// Wrapped, not passed by reference: a watcher hands its callback (newValue,
// oldValue), which would arrive as `silent` and make every tab switch a silent
// one — the list would sit on the previous scope's cards with no sign of work.
watch(scope, () => load())
onMounted(() => load())

/**
 * The second press.
 *
 * Cancelling is the one action here that cannot be undone — a released slot may
 * be gone by the time anyone changes their mind — and the button that does it
 * sits at the bottom of a dialog whose other controls are all harmless, at the
 * exact spot a thumb rests. So the red button arms first and commits second,
 * and the copy changes between the two so the second press is plainly a
 * different question from the first.
 *
 * Not a native `confirm()`: it is unstyleable, unlocalized by us, and blocks the
 * Telegram WebView while it is up.
 */
const cancelArmed = ref(false)

function startCancel(appointment: ClientAppointment) {
  cancelling.value = appointment
  cancelReason.value = ''
  cancelArmed.value = false
}

// Reopening must always start from the safe state, however it was left.
watch(cancelling, (target) => {
  if (!target) cancelArmed.value = false
})

async function confirmCancel() {
  const target = cancelling.value
  if (!target || cancelBusy.value) return

  if (!cancelArmed.value) {
    cancelArmed.value = true
    return
  }

  cancelBusy.value = true
  // The body is optional; an empty reason means "omit it" and the backend
  // stores its own default rather than a blank string.
  const result = await cancel(target.appointmentId, cancelReason.value.trim() || undefined)
  cancelBusy.value = false

  if (!result.success) {
    // canCancel was computed when the list was fetched, so a deadline can pass
    // while this screen is open. The 409 is the authority, not a bug.
    // The specific code says why — CLNB_4_2 is "the cancellation deadline has
    // passed". That is now a normal outcome rather than a stale-screen edge
    // case, since the button is offered regardless of the server's flags.
    error.value = i18nKeyForCode(result.error.code)
    cancelling.value = null
    void load()
    return
  }

  cancelling.value = null
  void load()
}

/**
 * `/appointments` is an exit route, so without this an edge swipe closed the
 * whole app out from under an open dialog or sheet. Registered after the
 * layout's handler, so it sits above it on the stack and claims the gesture
 * first — dismissing the overlay is what the user meant by "back".
 */
onMounted(() => {
  const unregister = registerSwipeBackHandler(() => {
    // Checked first: it is the only one that can be open on top of another.
    if (shopDetailsOpen.value) {
      shopDetailsOpen.value = false
      return true
    }
    if (rescheduling.value) {
      rescheduling.value = null
      return true
    }
    if (cancelling.value) {
      cancelling.value = null
      return true
    }
    if (bookingAt.value) {
      bookingAt.value = null
      return true
    }
    return false
  })
  onUnmounted(unregister)
})

/** The shop name offers two things; this is the chooser between them. */
function openShop(appointment: ClientAppointment) {
  bookingAt.value = appointment
}

/**
 * The salon behind this appointment, in a drawer.
 *
 * `shopDetailsRef` is kept separate from `shopDetailsOpen` and deliberately not
 * cleared on close: the drawer needs a shopRef for the whole of its closing
 * animation, and holding the last one also means reopening the same salon finds
 * its card already in the store.
 */
const shopDetailsRef = ref<string | null>(null)
const shopDetailsOpen = ref(false)

function openShopDetails() {
  const target = bookingAt.value
  if (!target) return
  bookingAt.value = null
  shopDetailsRef.value = target.shopExternalId
  shopDetailsOpen.value = true
}

/**
 * Book at this shop again. `shopExternalId` is a valid shopRef by itself, so the
 * shop page resolves it without anything remembered from here.
 */
function confirmOpenShop() {
  const target = bookingAt.value
  if (!target) return
  bookingAt.value = null
  void navigateTo(`/shop/${target.shopExternalId}`)
}

function onRescheduled() {
  rescheduling.value = null
  void load()
}

/* ------------------------------------------------- scrolling: top, and refresh */

/**
 * The page owns this scrollbar now, rather than the layout's `.main-content`.
 * The header is pinned outside it, so `.main-content` no longer moves and
 * reading its scrollTop would report 0 forever.
 */
const scrollRegion = ref<HTMLElement | null>(null)
const scrolledDown = ref(false)

/**
 * Roughly two cards' worth. Low enough that the button is there when you want
 * it, high enough that it never flickers in on a list that barely moves — and
 * on a list too short to scroll it can never appear at all.
 */
const SHOW_AFTER_PX = 240

function onScroll() {
  scrolledDown.value = (scrollRegion.value?.scrollTop ?? 0) > SHOW_AFTER_PX
}

/** Reduced motion suppresses exactly this kind of long animated travel. */
const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

function scrollToTop() {
  scrollRegion.value?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

/** Silent, so the cards stay put while the pull indicator does the talking. */
const pull = usePullToRefresh(() => scrollRegion.value, () => load(true))

/**
 * Swipe sideways to move between the two scopes, in the order the tabs show
 * them: dragging left goes Upcoming → History, dragging right comes back.
 */
const SCOPES = ['upcoming', 'history'] as const

function stepScope(by: 1 | -1) {
  const at = SCOPES.indexOf(scope.value)
  const next = SCOPES[at + by]
  // No wrap-around: swiping past the last tab should feel like a wall, not
  // teleport back to the first.
  if (next && next !== scope.value) scope.value = next
}

const swipe = useHorizontalSwipe(
  () => stepScope(1),
  () => stepScope(-1),
)

/*
 * One touch stream, two readers. Both are given every event: the pull owns
 * vertical travel from the top and is the only one that ever calls
 * preventDefault, while the swipe reads horizontal travel and decides at
 * lift-off. Neither can consume the gesture out from under the other, so a
 * diagonal drag simply fails both dominance checks and does nothing.
 */
function onTouchStart(event: TouchEvent) {
  pull.onTouchStart(event)
  swipe.onTouchStart(event)
}

// Only the pull reads mid-gesture movement; the swipe decides at lift-off.
const onTouchMove = pull.onTouchMove

function onTouchEnd(event: TouchEvent) {
  void pull.onTouchEnd()
  swipe.onTouchEnd(event)
}

onMounted(() => scrollRegion.value?.addEventListener('scroll', onScroll, { passive: true }))
onUnmounted(() => scrollRegion.value?.removeEventListener('scroll', onScroll))
</script>

<template>
  <!--
    The title and the new-booking button are pinned; the tabs and the list scroll
    beneath them. That split is deliberate — the tabs are cheap to scroll back to
    (the button at the foot of this file does it in one tap), whereas the way to
    start a new booking should never be more than a glance away.

    `min-h-0` is what makes the split work at all: this is a flex child of
    `.main-content`, and a flex item defaults to `min-height: auto`, which
    refuses to shrink below its content — so the scroll region below would grow
    the page instead of scrolling inside it.

    `pt-2`, not `pt-6`: `.main-content` already pads by `--tg-top-offset`, which
    clears Telegram's own controls. Everything on top of that is pure gap, and
    24px of it left the title floating well below the buttons.
  -->
  <main class="mx-auto flex w-full min-h-0 max-w-md flex-1 flex-col pt-2">
    <!--
      Until now this screen was a cul-de-sac: it is where the app opens for a
      returning client, with no route to booking anywhere new.
    -->
    <header class="mb-4 flex shrink-0 items-center justify-between gap-3 px-4">
      <h1 class="text-xl font-medium text-fg">{{ t('appointments.title') }}</h1>
      <!--
        Black fill, white outline — the inverse of the default variant, which is
        a near-white pill. `outline` alone is not enough: its border is
        `border-border` (#262626), which all but disappears on the black page,
        so the edge is restated in `border-fg`.
      -->
      <Button size="sm" variant="outline" class="border-fg" @click="navigateTo('/join')">
        {{ t('appointments.newBooking') }}
      </Button>
    </header>

    <!--
      Everything below scrolls, including the tabs.

      `@touchmove` is deliberately NOT `.passive`: the pull handler calls
      preventDefault, without which the list rubber-bands out from under the
      indicator on iOS. `overscroll-contain` stops the gesture chaining up into
      the layout once this region is at its end.

      `overflow-x-hidden` is not decoration. Setting `overflow-y` to anything but
      `visible` forces the *other* axis to compute to `auto` — so this region
      became horizontally scrollable the moment anything inside it was wider than
      its box, and the whole page could be dragged sideways. The gutter now lives
      on the children rather than here, so nothing overflows; this is the guard
      that keeps a future stray width from bringing the drag back.
    -->
    <div
      ref="scrollRegion"
      class="relative flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden
             overscroll-contain pb-10"
      @touchstart.passive="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchEnd"
    >
      <PullIndicator :pull="pull" />

      <!--
        Scopes, not statuses. A booking nobody marked complete leaves `upcoming`
        by itself once its end time passes and shows up in `history` still
        labelled CONFIRMED — so the split is the server's to make, and the tab
        just asks for one.

        Also switchable by swiping the list sideways; the tabs stay because a
        gesture nobody is told about is not a control.
      -->
      <div class="mx-4 mb-4 flex shrink-0 gap-1 rounded-xl bg-surface p-1">
        <button
          v-for="value in (['upcoming', 'history'] as const)"
          :key="value"
          type="button"
          class="flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
          :class="scope === value ? 'bg-action text-action-fg' : 'text-fg-muted'"
          @click="scope = value"
        >
          {{ t(`appointments.${value}`) }}
        </button>
      </div>

      <!--
        Above the list, not after it. An error about an action taken at the top
        of a long list would otherwise sit a screenful below the person it is for.
      -->
      <p v-if="error" class="mb-3 shrink-0 px-4 text-center text-sm text-danger">{{ t(error) }}</p>

      <p v-if="loading" class="flex flex-1 items-center justify-center px-4 text-sm text-fg-subtle">
        {{ t('common.loading') }}
      </p>

      <section
        v-else-if="needsPhone"
        class="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center"
      >
        <p class="text-sm text-fg-muted">{{ t('appointments.verifyFirst') }}</p>
        <Button class="w-full max-w-xs" @click="navigateTo('/verify-phone')">
          {{ t('phone.share') }}
        </Button>
      </section>

      <section
        v-else-if="items.length === 0"
        class="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center"
      >
        <p class="text-sm text-fg-muted">
          {{ scope === 'history' ? t('appointments.emptyHistory') : t('appointments.empty') }}
        </p>
      </section>

      <!--
        A feed, not a stack of cards. `divide-y` draws one hairline between rows
        and none at the ends, so the list has no outline of its own.

        No negative margin here any more: the page gutter moved onto the header,
        the tabs and each row, so this list is already full width and the
        hairlines run edge to edge without anything overflowing sideways.
      -->
      <div v-else class="divide-y divide-border">
        <AppointmentCard
          v-for="appointment in items"
          :key="appointment.appointmentId"
          :appointment="appointment"
          @cancel="startCancel"
          @reschedule="rescheduling = $event"
          @open-shop="openShop"
        />
      </div>
    </div>

    <!--
      Back to the top. Appears only once the tabs are actually out of reach, so
      it never covers a card on a list short enough not to need it.

      `fixed`, not `absolute`: it sits outside the scroll region on purpose, so
      it neither travels with the list nor gets clipped by that region's
      `overflow`. Inset from the bottom by the same `--tg-bottom-offset` the
      layout pads by, or it lands under Telegram's own bottom chrome on the
      phones that have any.
    -->
    <Transition name="to-top">
      <button
        v-if="scrolledDown"
        type="button"
        class="fixed right-4 z-40 flex size-14 items-center justify-center rounded-full
               border border-border bg-surface-raised text-fg shadow-lg
               active:bg-surface"
        :style="{ bottom: 'calc(1.25rem + var(--tg-bottom-offset, 0px))' }"
        :aria-label="t('appointments.toTop')"
        @click="scrollToTop"
      >
        <ArrowUp :size="24" aria-hidden="true" />
      </button>
    </Transition>

    <!--
      What the shop name offers: book here again, or just look the salon up. The
      name is repeated here because the tap that opened this may have been meant
      for the row around it, and naming the salon is what makes that obvious.

      Booking is the primary action and leaves the page; the details drawer
      opens over it, so the two are stacked rather than side by side — they are
      not a confirm/cancel pair and should not look like one.
    -->
    <div
      v-if="bookingAt"
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4"
      @click.self="bookingAt = null"
    >
      <!--
        `relative overflow-hidden` for the watermark: it is absolutely placed
        and square, so without the clip its corners would poke out past the
        rounded ones.
      -->
      <div
        class="relative w-full max-w-md overflow-hidden rounded-3xl border border-border
               bg-surface p-5"
      >
        <ShopWatermark :text="bookingAt.shopName" />

        <div class="relative">
          <h2 class="text-base font-medium text-fg">{{ t('appointments.bookAgainConfirm') }}</h2>
          <p class="mt-1 text-sm text-fg-muted">{{ bookingAt.shopName }}</p>

          <div class="mt-4 flex flex-col gap-2">
            <Button @click="confirmOpenShop">{{ t('appointments.newBooking') }}</Button>
            <Button variant="outline" @click="openShopDetails">
              {{ t('appointments.shopDetails') }}
            </Button>
            <Button variant="ghost" @click="bookingAt = null">{{ t('common.close') }}</Button>
          </div>
        </div>
      </div>
    </div>

    <!--
      Fetches on open, so a list of a dozen salons costs a dozen requests only if
      someone actually asks for all twelve.
    -->
    <LazyShopDetailsDrawer
      v-if="shopDetailsRef"
      v-model="shopDetailsOpen"
      :shop-ref="shopDetailsRef"
    />

    <!-- Cancel, with an optional reason. -->
    <div
      v-if="cancelling"
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4"
      @click.self="cancelling = null"
    >
      <div
        class="relative w-full max-w-md overflow-hidden rounded-3xl border border-border
               bg-surface p-5"
      >
        <ShopWatermark :text="cancelling.shopName" />

        <div class="relative">
          <h2 class="text-base font-medium text-fg">{{ t('appointments.cancelConfirm') }}</h2>
          <p class="mt-1 text-sm text-fg-muted">{{ cancelling.shopName }}</p>

          <!--
            Asked for, not marked optional. It stays optional to the API — the
            cancel button never requires it — but labelling it "необязательно"
            invited skipping the one thing that makes the next booking easier.
          -->
          <Label for="cancel-reason" class="mt-4 block text-fg-muted">
            {{ t('appointments.cancelReason') }}
          </Label>
          <p class="mt-0.5 text-xs leading-snug text-fg-subtle">
            {{ t('appointments.cancelReasonHint') }}
          </p>
          <Textarea
            id="cancel-reason"
            v-model="cancelReason"
            :maxlength="REASON_MAX"
            :placeholder="t('appointments.cancelReasonPlaceholder')"
            rows="2"
            class="mt-2"
          />

          <!--
            Shown only once armed, and above the buttons rather than replacing
            the heading: the reason field stays visible, so someone who armed by
            accident can still see what they were doing.
          -->
          <p v-if="cancelArmed" class="mt-4 text-sm leading-snug text-danger">
            {{ t('appointments.cancelSure') }}
          </p>

          <div class="mt-4 flex gap-2">
            <Button variant="outline" class="flex-1" @click="cancelling = null">
              {{ t('appointments.keep') }}
            </Button>
            <Button
              variant="destructive"
              class="flex-1"
              :disabled="cancelBusy"
              @click="confirmCancel"
            >
              {{ cancelArmed ? t('appointments.cancelYes') : t('appointments.cancel') }}
            </Button>
          </div>
        </div>
      </div>
    </div>

    <RescheduleSheet
      v-if="rescheduling"
      :appointment="rescheduling"
      @done="onRescheduled"
      @close="rescheduling = null"
    />
  </main>
</template>

<style scoped>
/* Rises into place rather than appearing mid-scroll, which reads as a glitch. */
.to-top-enter-active,
.to-top-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.to-top-enter-from,
.to-top-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.9);
}

@media (prefers-reduced-motion: reduce) {
  .to-top-enter-active,
  .to-top-leave-active {
    transition: opacity 160ms ease;
  }

  .to-top-enter-from,
  .to-top-leave-to {
    transform: none;
  }
}
</style>

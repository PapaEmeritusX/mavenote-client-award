<script setup lang="ts">
import { useShopApi } from '~/composables/client/useShopApi'
import { useShopCategoriesApi } from '~/composables/client/useShopCategoriesApi'
import { useAvailabilityApi } from '~/composables/client/useAvailabilityApi'
import { useBookingStore } from '~/stores/booking'
import { usePullToRefresh } from '~/composables/usePullToRefresh'
import { toWireDate } from '~/lib/wire'
import { i18nKeyForCode } from '~/types/api/errorCodes'
import type { AvailabilityMonth, ShopCard, ShopCategoryTree } from '~/types/api/client'

definePageMeta({ middleware: 'onboarding' })

const route = useRoute()
const { t } = useI18n()
const { getShop } = useShopApi()
const { getCategoryTree } = useShopCategoriesApi()
const { searchSlots } = useAvailabilityApi()
const booking = useBookingStore()

const shopRef = computed(() => String(route.params.shopId))

const shop = ref<ShopCard | null>(null)
/**
 * §7a, fetched alongside the shop card rather than gating it. The selector
 * renders the flat list until this arrives and re-groups when it does, so a
 * slow or failed tree costs arrangement — never the ability to book.
 */
const categoryTree = ref<ShopCategoryTree | null>(null)
/**
 * True only while the first tree request is in flight. `categoryTree` being
 * null cannot answer "loading?" on its own — it is also what a shop that filed
 * nothing leaves behind — and the selector needs to tell those apart to avoid
 * flashing the ungrouped list before the grouped one.
 */
const loadingCategories = ref(false)
const availability = ref<AvailabilityMonth | null>(null)
/** The shop card failed to load. There is no page without it. */
const error = ref<string | null>(null)
/**
 * The slot search failed. Kept apart from `error` because the two are about
 * different things and clear at different times: a shop that will not load is
 * terminal, while a slot search is re-run on every change to the selection and
 * its complaint must not outlive the selection that caused it.
 */
const slotsError = ref<string | null>(null)
const loadingShop = ref(true)
const loadingSlots = ref(false)

function currentMonth() {
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() + 1 }
}

/** The month the calendar is currently showing. */
const visibleMonth = ref<{ year: number; month: number }>(currentMonth())

const bookingDisabled = computed(() => shop.value?.onlineBookingEnabled === false)

const daysOfMonth = computed(() => availability.value?.days ?? [])

/** Slots for the chosen day — already in memory from the month request. */
const slotsForSelectedDay = computed(() => {
  if (!booking.selectedDate) return []
  const key = toWireDate(booking.selectedDate)
  return daysOfMonth.value.find((d) => toWireDate(d.date) === key)?.slots ?? []
})

/**
 * `silent` keeps the built page on screen while refetching, instead of dropping
 * it back to "Loading…". Used by pull-to-refresh, where blanking a screen the
 * user has already made choices on would be the opposite of what they asked for.
 */
async function loadShop(silent = false) {
  if (!silent) loadingShop.value = true
  const result = await getShop(shopRef.value)
  loadingShop.value = false

  if (!result.success) {
    error.value = i18nKeyForCode(result.error.code)
    return
  }
  shop.value = result.data
  // Discards any selection made at a different salon.
  booking.bindToShop(result.data.shopExternalId)

  // Set in the same synchronous run as `shop` above, before the await below
  // yields: Vue flushes once, so the selector's first paint already knows the
  // tree is coming and never renders the ungrouped list it would have to
  // replace. Cleared either way — a tree that 404s or times out leaves this
  // false with `categoryTree` null, which is the selector's cue to fall back.
  loadingCategories.value = true

  // Deliberately not awaited by the caller and deliberately not surfacing its
  // error: this only decides how the services are arranged. A shop whose tree
  // 404s or times out is still perfectly bookable from the flat list, and
  // showing an error banner over a working screen would be a lie.
  const tree = await getCategoryTree(shopRef.value)
  loadingCategories.value = false
  if (tree.success) categoryTree.value = tree.data
}

/**
 * Availability is meaningless without a selection — the endpoint requires
 * `serviceVariantIds`, and slots come back sized for their combined duration.
 */
async function loadAvailability() {
  if (!booking.hasServices || bookingDisabled.value) {
    availability.value = null
    /*
     * Cleared here, and this line is the whole of a real bug.
     *
     * Without it, a failed search left its message on screen with nothing
     * selected and no way to get rid of it: every later call either failed
     * again or returned through this branch, which used to skip the reset. It
     * read as "removing the service caused the error", because clearing the
     * selection is the moment the red line becomes the only thing left on the
     * page — the times it was sitting under have just gone.
     */
    slotsError.value = null
    return
  }

  loadingSlots.value = true
  const result = await searchSlots({
    shopRef: shopRef.value,
    year: visibleMonth.value.year,
    month: visibleMonth.value.month,
    serviceVariantIds: booking.selectedVariantIds,
  })
  loadingSlots.value = false

  if (!result.success) {
    slotsError.value = i18nKeyForCode(result.error.code)
    availability.value = null
    return
  }
  slotsError.value = null
  availability.value = result.data
}

function onMonthChange(month: { year: number; month: number }) {
  visibleMonth.value = month
  void loadAvailability()
}

// Any change to the selection invalidates the slot sizes, so refetch. The store
// has already cleared the chosen day and time by the time this runs.
watch(() => booking.selectedVariantIds, loadAvailability, { deep: true })

onMounted(() => loadShop())

/**
 * Pull down to refetch the shop, its category tree and the visible month's
 * availability.
 *
 * The selection survives, and not by accident: `bindToShop` early-returns when
 * the shop reference is unchanged, so the reset it performs on a *different*
 * salon never fires here. Services, day and time all stay exactly as picked, and
 * `loadAvailability` re-reads them to size the new slots.
 *
 * Refreshing this screen is worth the gesture precisely because slots go stale
 * while you deliberate — someone else books the 14:00 you were considering.
 *
 * The scroller is the layout's, not this page's: `<main>` here has no overflow
 * of its own, so the handlers ride the page element and the touch events bubble
 * up to the element that actually scrolls.
 */
const main = ref<HTMLElement | null>(null)
const pull = usePullToRefresh(
  () => main.value?.closest('.main-content') as HTMLElement | null,
  async () => {
    await loadShop(true)
    await loadAvailability()
  },
)

/* ------------------------------------------------------- calendar scroll room */

const calendarSection = ref<HTMLElement | null>(null)

/**
 * Height of the block that must still be on screen when the page has scrolled as
 * far as it will go: the duration/total summary down to the bottom of the month.
 *
 * The summary is the top of it, not the calendar. Scrolling the month up used to
 * carry the total off under Telegram's controls, which is the one number a
 * client wants in view while picking a time. Including it also drops the
 * calendar to a more comfortable height rather than jamming it against the
 * chrome.
 *
 * Measured, never assumed. The month is five or six week rows depending on which
 * one it is, the summary grows a line per service, and both scale with the
 * device font — a constant here is wrong for half the year on every phone. Too
 * small strands the month mid-screen; too large lets it sail off the top, which
 * is the overscroll that felt wrong.
 */
const anchoredBlock = ref(0)

/**
 * The same measurement for an OPEN SERVICE ROW: everything from the top of the
 * row down to the end of the content.
 *
 * A row with option sets grows a dropdown inside itself, and a shop with twenty
 * services puts the interesting ones near the bottom of a long list. Opening one
 * there extends the page under the Continue bar and Telegram's chrome, where the
 * document simply ends — there is nothing left to scroll, so the answers cannot
 * be brought into view at all. The room below is what fixes it, exactly as it
 * does for the month.
 *
 * Zero when nothing is open, which is the common case and costs nothing.
 */
const openRowBlock = ref(0)

/** The trailing spacer, and the boundary every block is measured up to. */
const bottomSpacer = ref<HTMLElement | null>(null)

function measureAnchoredBlock() {
  measureOpenRowBlock()

  const calendar = calendarSection.value
  if (!calendar) {
    anchoredBlock.value = 0
    return
  }
  // Both offsetTops resolve against <main>, the nearest positioned ancestor.
  const summary = main.value?.querySelector<HTMLElement>('[data-booking-summary]') ?? null
  const bottom = calendar.offsetTop + calendar.offsetHeight
  const top = summary ? summary.offsetTop : calendar.offsetTop
  const next = Math.max(0, bottom - top)

  // Only on a real change. This runs from a ResizeObserver on <main>, and the
  // value it produces resizes <main> — the guard is what stops that settling
  // into a resize loop over sub-pixel jitter.
  if (Math.abs(next - anchoredBlock.value) > 0.5) anchoredBlock.value = next
}

/**
 * Measured up to the spacer's own top, never to the bottom of <main>.
 *
 * That is what keeps this from oscillating. The value sizes the spacer, the
 * spacer is part of <main>, and measuring to <main>'s bottom would feed the
 * spacer's height back into its own input — it would grow, shrink, and settle
 * nowhere. `offsetTop` of the last element does not move when that element gets
 * taller, so the loop is broken by construction rather than by a threshold.
 *
 * Measuring to the spacer also means the month's own room, which sits above it,
 * counts as room already provided: with a service chosen the page usually has
 * enough scroll left and this contributes nothing.
 */
function measureOpenRowBlock() {
  const spacer = bottomSpacer.value
  const openRow = main.value?.querySelector<HTMLElement>('[data-service-open]') ?? null
  const next = spacer && openRow ? Math.max(0, spacer.offsetTop - openRow.offsetTop) : 0

  if (Math.abs(next - openRowBlock.value) > 0.5) openRowBlock.value = next
}

/**
 * Re-measure once the picker has actually rendered the change.
 *
 * The ResizeObserver below catches anything that alters <main>'s height, which
 * is most of it — but not swapping between two services whose panels render the
 * same height. That changes WHICH row is open without changing the page at all,
 * so the observer stays silent and the room would still be measured from the row
 * that just closed. `openChange` covers exactly that gap; `nextTick` is what
 * makes the new row's position readable.
 */
async function remeasureAfterRender() {
  await nextTick()
  measureAnchoredBlock()
}

/**
 * One observer on <main> rather than several on the parts. Every input moves for
 * the same reasons — a service added, a month with an extra week — and they all
 * change <main>'s height, so watching it catches the lot without three
 * observers that can disagree about when they ran.
 */
let layoutObserver: ResizeObserver | null = null

watch(
  main,
  (el) => {
    layoutObserver?.disconnect()
    layoutObserver = null
    if (!el || typeof ResizeObserver === 'undefined') return
    layoutObserver = new ResizeObserver(measureAnchoredBlock)
    layoutObserver.observe(el)
  },
  { immediate: true },
)

onUnmounted(() => layoutObserver?.disconnect())

/** Matches `pb-28` on <main>, the clearance for the fixed Continue bar. */
const TRAILING_PAD_REM = 7
/** A little air under Telegram's controls, so the summary is not jammed to them. */
const BREATHING_REM = 0.5

/**
 * Just enough room to bring that block to the top of the screen, and no more.
 *
 * Everything that eats into the usable height is subtracted, for the same reason
 * the top of the page respects `--tg-top-offset`: scroll distance is measured
 * against the *scrollport*, which spans the full viewport, while the space a
 * person can actually see is that minus Telegram's chrome at both ends. Leave
 * either out and the page overscrolls by exactly that much.
 *
 *   100dvh                      the scrollport
 *   − --tg-top-offset           Telegram's controls, which the block must clear
 *   − --tg-bottom-offset        its bottom chrome
 *   − the summary and month     what stays on screen once scrolled to the end
 *   − 7rem                      <main>'s pb-28, clearance for the Continue bar
 *   − 0.5rem                    air, so the summary is not flush to the chrome
 *
 * Floored at zero: on a short screen with a tall month the sum goes negative,
 * and a negative min-height is invalid CSS that would drop the whole rule.
 */
const overscrollStyle = computed(() => ({
  minHeight:
    `max(0px, calc(100dvh` +
    ` - var(--tg-top-offset, 0px)` +
    ` - var(--tg-bottom-offset, 0px)` +
    ` - ${anchoredBlock.value}px` +
    ` - ${TRAILING_PAD_REM + BREATHING_REM}rem))`,
}))

/**
 * The same sum for an open service row: enough to bring its top to the top of
 * the screen, and nothing when no row is open.
 *
 * Collapses to zero on its own once the content below the row is already a
 * screen tall — with a service chosen, the month's room usually covers it — so
 * the two never stack into a page that scrolls into emptiness.
 */
const openRowStyle = computed(() =>
  openRowBlock.value === 0
    ? {}
    : {
        minHeight:
          `max(0px, calc(100dvh` +
          ` - var(--tg-top-offset, 0px)` +
          ` - var(--tg-bottom-offset, 0px)` +
          ` - ${openRowBlock.value}px` +
          ` - ${TRAILING_PAD_REM + BREATHING_REM}rem))`,
      },
)

/*
 * Choosing a date deliberately does NOT scroll the page.
 *
 * An earlier version lifted the month to the top on selection. Two things were
 * wrong with it: `scrollIntoView` aligns to the scroll container's padding box,
 * and `.main-content` is padded by `--tg-top-offset`, so the section landed
 * under Telegram's own controls rather than below them — it overshot. More
 * importantly, the page moving on its own takes the screen away from someone who
 * may still be reading the month they just tapped.
 *
 * The room to scroll there by hand is provided instead; see the times section.
 */

function goToConfirm() {
  if (!booking.isComplete) return
  void navigateTo(`/shop/${shopRef.value}/book`)
}
</script>

<template>
  <!--
    `relative` so PullIndicator has something to position against, and
    `@touchmove` deliberately NOT `.passive` — the handler calls preventDefault,
    without which the page rubber-bands out from under the indicator on iOS.
  -->
  <main
    ref="main"
    class="relative mx-auto w-full max-w-md px-4 pb-28 pt-6"
    @touchstart.passive="pull.onTouchStart"
    @touchmove="pull.onTouchMove"
    @touchend="pull.onTouchEnd"
    @touchcancel="pull.onTouchEnd"
  >
    <PullIndicator :pull="pull" />

    <p v-if="loadingShop" class="py-16 text-center text-sm text-fg-subtle">
      {{ t('common.loading') }}
    </p>

    <template v-else-if="shop">
      <!--
        The salon's own block — name, blurb, contacts, code — on its own surface,
        carrying the same watermark as the drawer and the appointment dialogs,
        rounded off at both ends. The bottom edge is what separates "who this
        place is" from "what you are choosing", which were previously one
        undifferentiated column.

        The top edge is the reason for the arithmetic. `.main-content` pads the
        page down by `--tg-top-offset`, which clears Telegram's floating buttons
        as well as the notch — right for text, wrong for a surface, because it
        left the block starting *below* the buttons with a flat black band cut
        across the screen above it. Pulling back by `--tg-chrome-top` on top of
        the page's own `pt-6` starts the block at the device safe area instead:
        its rounded corners sit behind Telegram's controls, which now float over
        the salon's own surface, and the strip above stays pure black so the
        phone's clock and indicators keep their contrast. Same trick as
        kapitel's header card.

        The padding puts that height back inside, so the name still clears the
        buttons even though the background no longer does.

        `-mx-4` reaches past the page's side padding to the screen edges;
        `px-4` puts the content back. PullIndicator is `z-10` and this is not,
        so the indicator still comes down over it rather than behind it.
      -->
      <div
        class="page-top-surface relative -mx-4 mb-5 overflow-hidden rounded-3xl bg-surface px-4 pb-5"
      >
        <ShopWatermark :text="shop.shopName" />
        <!-- Shared with the drawer the appointments list opens; see ShopHeader.vue. -->
        <ShopHeader :shop="shop" class="relative" />
      </div>

      <!--
        onlineBookingEnabled: false is a state, not an error (API doc §7) — the
        shop card is still served and still worth showing.
      -->
      <div
        v-if="bookingDisabled"
        class="rounded-2xl border border-border bg-surface px-4 py-6 text-center"
      >
        <p class="text-fg">{{ t('booking.unavailable') }}</p>
        <p class="mt-1 text-sm text-fg-muted">{{ t('booking.unavailableHint') }}</p>
      </div>

      <!--
        No "the master has to confirm this" notice here. It is true of the shop,
        not of anything the client has done yet, and as a bordered box above the
        service list it read as a warning about a booking that does not exist —
        the first thing on the page, ahead of the services it is about. It lives
        on the summary in `book.vue` instead, next to the booking it qualifies,
        at the moment the client is actually committing to one.
      -->
      <template v-else>
        <h2 class="mb-2 text-sm font-medium text-fg-muted">{{ t('booking.chooseServices') }}</h2>
        <ServiceSelector
          :services="shop.services"
          :selected-ids="booking.selectedVariantIds"
          :category-tree="categoryTree"
          :categories-loading="loadingCategories"
          @toggle="booking.toggleVariant"
          @add="booking.addVariant"
          @remove="booking.removeVariant"
          @open-change="remeasureAfterRender"
        />

        <!--
          `remove` drops one of a repeated line; `clear` drops the line whole.
          Wiring both to the same handler would make the × a decrement and leave
          no way out of a line booked five times.
        -->
        <SelectedServices
          :services="shop.services"
          :selected-ids="booking.selectedVariantIds"
          @add="booking.addVariant"
          @remove="booking.removeVariant"
          @clear="booking.toggleVariant"
        />

        <section v-if="booking.hasServices" ref="calendarSection" class="mt-6">
          <h2 class="mb-2 text-sm font-medium text-fg-muted">{{ t('booking.chooseDate') }}</h2>
          <BookingCalendar
            :days="daysOfMonth"
            :selected-date="booking.selectedDate"
            :loading="loadingSlots"
            @select-date="booking.setDate"
            @month-change="onMonthChange"
          />
        </section>

        <!--
          A screen of scroll room, opened as soon as the CALENDAR is — not when
          the times are.

          That timing is the whole point. The room lets the month be dragged
          clear to the top of the screen while you are still choosing a day; the
          times then render into the space already below it, in view, with
          nothing left to scroll. Tying the room to the times instead meant
          picking a day, finding them off-screen, and scrolling a second time to
          reach what you had just asked for.

          `min-h`, one screen exactly, and empty until a day is chosen. A day
          with many slots grows past it and wastes nothing; a day with three
          leaves blank space below the last, which is the price of being able to
          scroll that far and is only ever seen by someone deliberately scrolling
          past everything. Anything less is a guess about how tall the calendar
          renders on a given phone, and guessing short is what strands it
          mid-screen.
        -->
        <div v-if="booking.hasServices" :style="overscrollStyle">
          <section v-if="booking.selectedDate" class="mt-6">
            <TimeSlotPicker
              :slots="slotsForSelectedDay"
              :selected="booking.selectedSlot"
              @select="booking.setSlot"
            />
          </section>
        </div>
      </template>

      <!-- The slot search's complaint, under the thing that caused it. -->
      <p v-if="slotsError" class="mt-4 text-center text-sm text-danger">{{ t(slotsError) }}</p>
    </template>

    <p v-else-if="error" class="py-16 text-center text-sm text-danger">{{ t(error) }}</p>

    <!--
      Scroll room for an open service row, and the boundary every block above is
      measured up to.

      Always rendered, never conditional: `measureOpenRowBlock` reads its
      `offsetTop` to find where the content ends, and an element that appears
      only once a row is open has no position to read at the moment the row
      opens. Empty and zero-height the rest of the time.

      Last in the flow deliberately. Scroll room is a property of the document,
      not of the row that needs it, so putting it here adds the distance without
      pushing the month or the times down.
    -->
    <div ref="bottomSpacer" :style="openRowStyle" aria-hidden="true" />

    <!--
      Pinned above the safe area rather than inline: the page scrolls, and a
      continue button that scrolls away on a long service list is a dead end.

      No bar and no top border. A hairline plus a solid panel reads as chrome
      bolted onto the page; a gradient that dissolves into the background lets
      the content simply fade out under the button instead. The wrapper is
      pointer-events-none so the invisible upper half of that gradient does not
      swallow taps meant for the times behind it — only the button itself takes
      pointer events.
    -->
    <div
      v-if="booking.isComplete"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-bg via-bg to-transparent px-4 pt-10"
      :style="{ paddingBottom: 'calc(1rem + var(--tg-safe-area-inset-bottom, 0px))' }"
    >
      <Button class="pointer-events-auto mx-auto block w-full max-w-md" @click="goToConfirm">
        {{ t('booking.continue') }}
      </Button>
    </div>
  </main>
</template>

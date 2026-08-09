/**
 * Pure booking arithmetic: totals, duration formatting, and the slot-period
 * bucketing the calendar and the time grid both read from.
 *
 * Kept free of Vue and of the API layer so the boundary cases — which are all
 * off-by-one risks around noon and 18:00 — can be tested directly.
 */
import type { DailyAvailability, ServiceVariant, Slot } from '~/types/api/client'
import type { TimeOfDay } from '~/lib/wire'

/** Morning / day / evening, in the order they are rendered. */
export const SLOT_PERIODS = ['morning', 'day', 'evening'] as const
export type SlotPeriod = (typeof SLOT_PERIODS)[number]

/**
 * NARROW NO-BREAK SPACE (U+202F), written as an escape rather than typed
 * literally so the separator is visible in source and cannot silently drift
 * into a plain space or U+00A0 — which is exactly how this first broke.
 */
export const NBSP = '\u202F'

/**
 * How many times one variant may be added to a single booking.
 *
 * Mirrors `ServiceVariantSelection.MAX_OCCURRENCES_PER_VARIANT` on the server,
 * which rejects an over-long request with `CLNB_1_5`. Enforced here as well so
 * the plus button stops rather than letting the client build a booking the
 * server will refuse at the very end of the flow.
 */
export const MAX_PER_VARIANT = 10

/** Hour at which "morning" ends and "day" begins. */
const DAY_STARTS_AT = 12
/** Hour at which "day" ends and "evening" begins. */
const EVENING_STARTS_AT = 18

export function totalPrice(variants: ServiceVariant[]): number {
  return variants.reduce((sum, v) => sum + v.price, 0)
}

export function totalDuration(variants: ServiceVariant[]): number {
  return variants.reduce((sum, v) => sum + v.durationMinutes, 0)
}

/**
 * Split minutes into hours and minutes for display. Returns parts rather than a
 * string because the unit labels are localized — the caller composes them with
 * `t()`.
 */
export function splitDuration(minutes: number): { hours: number; minutes: number } {
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}

/**
 * Group thousands with a NARROW NO-BREAK SPACE (U+202F) rather than a plain
 * space, so an amount never wraps across lines at the end of a row.
 *
 * Deliberately not `Intl.NumberFormat`: its separator varies by locale, and this
 * app renders the same shop's prices to ru/uz/en users who must all read the
 * same number.
 */
export function formatPrice(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
}

export function periodOf(time: TimeOfDay): SlotPeriod {
  if (time.hour < DAY_STARTS_AT) return 'morning'
  if (time.hour < EVENING_STARTS_AT) return 'day'
  return 'evening'
}

export type SlotsByPeriod = Record<SlotPeriod, Slot[]>

/**
 * Bucket a day's slots by period, preserving arrival order within each. Every
 * period is present even when empty, so the template can iterate SLOT_PERIODS
 * without guarding.
 */
export function bucketSlotsByPeriod(slots: Slot[]): SlotsByPeriod {
  const grouped: SlotsByPeriod = { morning: [], day: [], evening: [] }
  for (const slot of slots) grouped[periodOf(slot.startTime)].push(slot)
  return grouped
}

/**
 * Which periods have at least one *available* slot — this drives the three dots
 * under each calendar day. A day whose slots are all taken shows no dots, which
 * is the honest signal.
 */
export function periodsWithSlots(slots: Slot[]): Record<SlotPeriod, boolean> {
  const present: Record<SlotPeriod, boolean> = { morning: false, day: false, evening: false }
  for (const slot of slots) {
    if (slot.available) present[periodOf(slot.startTime)] = true
  }
  return present
}

/**
 * Does this day have a genuine recommendation to offer?
 *
 * False means the backend ranked nothing — which happens when a shop has no
 * bookable services configured. There is then no suggestion to explain and
 * nothing to toggle away from, so the picker should show one plain list rather
 * than a "suggested" heading over the full set.
 */
export function hasSuggestions(slots: Slot[]): boolean {
  return slots.some((slot) => slot.available && slot.recommended)
}

/**
 * The times worth offering first: bookable *and* recommended.
 *
 * Booking a recommended slot leaves no unsellable sliver in the shop's day — the
 * backend measures that against the shop's own shortest bookable service.
 *
 * Falls back to every bookable slot when nothing is ranked, per the API doc:
 * `smartSlots` comes back empty for a shop with no bookable services, and an
 * empty picker on a day that is actually open would strand the client.
 */
export function suggestedSlots(slots: Slot[]): Slot[] {
  const bookable = slots.filter((slot) => slot.available)
  const ranked = bookable.filter((slot) => slot.recommended)
  return ranked.length > 0 ? ranked : bookable
}

/**
 * A day is bookable only if the shop is open and something is actually free.
 *
 * `undefined` is a real case, not defensive padding: the API clamps to the
 * shop's advance-booking window and omits days beyond it entirely, so a day the
 * calendar renders may simply not exist in the response.
 */
export function isDayBookable(day: DailyAvailability | undefined): boolean {
  if (!day || day.isShopClosed) return false
  return day.slots.some((slot) => slot.available)
}

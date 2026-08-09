import { describe, it, expect } from 'vitest'
import {
  totalPrice,
  totalDuration,
  splitDuration,
  formatPrice,
  periodOf,
  bucketSlotsByPeriod,
  periodsWithSlots,
  isDayBookable,
  SLOT_PERIODS,
  NBSP,
  suggestedSlots,
  hasSuggestions,
} from '~/lib/booking'
import type { DailyAvailability, ServiceVariant, Slot } from '~/types/api/client'

const variant = (over: Partial<ServiceVariant> = {}): ServiceVariant => ({
  variantId: 1,
  variantName: 'Классическая',
  price: 150_000,
  durationMinutes: 45,
  ...over,
})

const slot = (hour: number, minute = 0, available = true, recommended = false): Slot => ({
  recommended,
  date: { year: 2026, month: 7, day: 25 },
  startTime: { hour, minute },
  endTime: { hour: hour + 1, minute },
  available,
  durationMinutes: 60,
  formattedTime: `${hour}:00 - ${hour + 1}:00`,
})

describe('totalPrice', () => {
  it('sums the selected variants', () => {
    expect(totalPrice([variant({ price: 150_000 }), variant({ price: 80_000 })])).toBe(230_000)
  })

  it('is zero for an empty selection', () => {
    expect(totalPrice([])).toBe(0)
  })
})

describe('totalDuration', () => {
  it('sums the selected variants', () => {
    expect(totalDuration([variant({ durationMinutes: 45 }), variant({ durationMinutes: 30 })])).toBe(75)
  })

  it('is zero for an empty selection', () => {
    expect(totalDuration([])).toBe(0)
  })
})

describe('splitDuration', () => {
  it('splits into hours and minutes', () => {
    expect(splitDuration(75)).toEqual({ hours: 1, minutes: 15 })
  })

  it('handles a whole number of hours', () => {
    expect(splitDuration(120)).toEqual({ hours: 2, minutes: 0 })
  })

  it('handles under an hour', () => {
    expect(splitDuration(45)).toEqual({ hours: 0, minutes: 45 })
  })

  it('handles zero', () => {
    expect(splitDuration(0)).toEqual({ hours: 0, minutes: 0 })
  })
})

describe('formatPrice', () => {
  it('groups thousands with a non-breaking space', () => {
    // A regular space would let the amount wrap mid-number at the end of a row.
    expect(formatPrice(150_000)).toBe(`150${NBSP}000`)
  })

  it('leaves short amounts alone', () => {
    expect(formatPrice(500)).toBe('500')
  })

  it('handles zero', () => {
    expect(formatPrice(0)).toBe('0')
  })
})

describe('periodOf', () => {
  it('buckets before noon as morning', () => {
    expect(periodOf({ hour: 9, minute: 0 })).toBe('morning')
  })

  it('treats 11:59 as morning and 12:00 as day', () => {
    expect(periodOf({ hour: 11, minute: 59 })).toBe('morning')
    expect(periodOf({ hour: 12, minute: 0 })).toBe('day')
  })

  it('treats 17:59 as day and 18:00 as evening', () => {
    expect(periodOf({ hour: 17, minute: 59 })).toBe('day')
    expect(periodOf({ hour: 18, minute: 0 })).toBe('evening')
  })

  it('buckets late times as evening', () => {
    expect(periodOf({ hour: 21, minute: 30 })).toBe('evening')
  })
})

describe('bucketSlotsByPeriod', () => {
  it('groups slots into the three periods in order', () => {
    const grouped = bucketSlotsByPeriod([slot(19), slot(9), slot(14)])

    expect(grouped.morning.map((s) => s.startTime.hour)).toEqual([9])
    expect(grouped.day.map((s) => s.startTime.hour)).toEqual([14])
    expect(grouped.evening.map((s) => s.startTime.hour)).toEqual([19])
  })

  it('preserves the order slots arrived in within a period', () => {
    const grouped = bucketSlotsByPeriod([slot(10), slot(9), slot(11)])
    expect(grouped.morning.map((s) => s.startTime.hour)).toEqual([10, 9, 11])
  })

  it('returns every period even when empty', () => {
    const grouped = bucketSlotsByPeriod([])
    expect(Object.keys(grouped).sort()).toEqual([...SLOT_PERIODS].sort())
    expect(grouped.morning).toEqual([])
  })
})

describe('periodsWithSlots', () => {
  it('reports which periods have an available slot', () => {
    expect(periodsWithSlots([slot(9), slot(20)])).toEqual({
      morning: true,
      day: false,
      evening: true,
    })
  })

  it('ignores slots marked unavailable', () => {
    // A day can come back with slots that are all taken; the dot must not
    // promise availability that is not there.
    expect(periodsWithSlots([slot(9, 0, false)])).toEqual({
      morning: false,
      day: false,
      evening: false,
    })
  })
})

describe('isDayBookable', () => {
  const day = (over: Partial<DailyAvailability> = {}): DailyAvailability => ({
    date: { year: 2026, month: 7, day: 25 },
    isShopClosed: false,
    totalSlotsAvailable: 1,
    slots: [slot(10)],
    ...over,
  })

  it('is bookable with at least one available slot', () => {
    expect(isDayBookable(day())).toBe(true)
  })

  it('is not bookable when the shop is closed', () => {
    expect(isDayBookable(day({ isShopClosed: true, slots: [] }))).toBe(false)
  })

  it('is not bookable with no slots at all', () => {
    expect(isDayBookable(day({ slots: [], totalSlotsAvailable: 0 }))).toBe(false)
  })

  it('is not bookable when every slot is taken', () => {
    expect(isDayBookable(day({ slots: [slot(10, 0, false)] }))).toBe(false)
  })

  it('is not bookable when the day is missing entirely', () => {
    // Days beyond the shop's advance-booking window are simply absent from the
    // response rather than returned as closed.
    expect(isDayBookable(undefined)).toBe(false)
  })
})

describe('suggestedSlots', () => {
  it('keeps only the recommended, bookable ones', () => {
    const all = [slot(9, 0, true, true), slot(10, 0, true, false), slot(11, 0, true, true)]
    expect(suggestedSlots(all).map((s) => s.startTime.hour)).toEqual([9, 11])
  })

  it('ignores a recommended slot that is already taken', () => {
    expect(suggestedSlots([slot(9, 0, false, true)])).toEqual([])
  })

  it('falls back to every bookable slot when nothing is recommended', () => {
    // The API returns empty smartSlots when a shop has no bookable services
    // configured. Showing an empty picker there would strand the client on a
    // day that is actually open.
    const all = [slot(9), slot(10)]
    expect(suggestedSlots(all).map((s) => s.startTime.hour)).toEqual([9, 10])
  })

  it('is empty when there is nothing bookable at all', () => {
    expect(suggestedSlots([slot(9, 0, false)])).toEqual([])
    expect(suggestedSlots([])).toEqual([])
  })
})

describe('hasSuggestions', () => {
  it('is true only when a real recommendation exists', () => {
    expect(hasSuggestions([slot(9, 0, true, true)])).toBe(true)
  })

  it('is false when the list is only a fallback', () => {
    // Nothing was ranked, so there is no suggestion to explain or toggle away
    // from — the picker should show one plain list.
    expect(hasSuggestions([slot(9), slot(10)])).toBe(false)
  })
})

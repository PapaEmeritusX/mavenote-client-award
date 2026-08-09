import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBookingStore } from '~/stores/booking'
import { MAX_PER_VARIANT } from '~/lib/booking'

/**
 * `selectedVariantIds` is a **bag**: an id repeated n times is that variant
 * booked n times, and that list goes to the slot search and the booking call
 * verbatim. These specs pin the multiplicity rules, because everything
 * downstream — the slot's length, the price, the contracts the server writes —
 * is derived from the number of entries.
 */
describe('booking store — repeated variants', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('adds one entry per add, keeping duplicates', () => {
    const booking = useBookingStore()

    booking.addVariant(5)
    booking.addVariant(5)
    booking.addVariant(8)

    expect(booking.selectedVariantIds).toEqual([5, 5, 8])
  })

  it('counts occurrences', () => {
    const booking = useBookingStore()

    booking.addVariant(5)
    booking.addVariant(5)

    expect(booking.countOf(5)).toBe(2)
    expect(booking.countOf(8)).toBe(0)
  })

  /** The cap the server also enforces — `CLNB_1_5` if a request gets past us. */
  it('stops at the cap rather than building a booking the server will refuse', () => {
    const booking = useBookingStore()

    for (let i = 0; i < MAX_PER_VARIANT + 5; i++) booking.addVariant(5)

    expect(booking.countOf(5)).toBe(MAX_PER_VARIANT)
    expect(booking.canAdd(5)).toBe(false)
  })

  it('caps each variant separately', () => {
    const booking = useBookingStore()

    for (let i = 0; i < MAX_PER_VARIANT; i++) booking.addVariant(5)

    expect(booking.canAdd(8)).toBe(true)
    booking.addVariant(8)
    expect(booking.countOf(8)).toBe(1)
  })

  it('removes one occurrence, not the whole line', () => {
    const booking = useBookingStore()

    booking.addVariant(5)
    booking.addVariant(5)
    booking.addVariant(5)
    booking.removeVariant(5)

    expect(booking.countOf(5)).toBe(2)
  })

  /** Removing from a repeated line must not disturb what came before it. */
  it('removes the last occurrence, preserving earlier order', () => {
    const booking = useBookingStore()

    booking.addVariant(5)
    booking.addVariant(8)
    booking.addVariant(5)
    booking.removeVariant(5)

    expect(booking.selectedVariantIds).toEqual([5, 8])
  })

  it('ignores removing something that is not selected', () => {
    const booking = useBookingStore()

    booking.addVariant(5)
    booking.removeVariant(99)

    expect(booking.selectedVariantIds).toEqual([5])
  })

  /** The × on a line: five taps of minus should not be the only way out. */
  it('toggle clears every occurrence at once', () => {
    const booking = useBookingStore()

    booking.addVariant(5)
    booking.addVariant(5)
    booking.addVariant(8)
    booking.toggleVariant(5)

    expect(booking.selectedVariantIds).toEqual([8])
  })

  it('toggle adds one when there are none', () => {
    const booking = useBookingStore()

    booking.toggleVariant(5)

    expect(booking.selectedVariantIds).toEqual([5])
  })

  it('clearServiceVariants drops every occurrence of the ids it is given', () => {
    const booking = useBookingStore()

    booking.addVariant(5)
    booking.addVariant(5)
    booking.addVariant(8)
    booking.clearServiceVariants([5])

    expect(booking.selectedVariantIds).toEqual([8])
  })

  /**
   * Slots come back sized for the COMBINED duration, so a second copy of a
   * variant invalidates a time picked for one copy exactly as a new service
   * would. Adding the duplicate must discard it.
   */
  it('discards the chosen time when a duplicate is added or removed', () => {
    const booking = useBookingStore()
    const slot = { startTime: { hour: 14, minute: 0 }, endTime: { hour: 15, minute: 0 } }

    booking.addVariant(5)
    booking.setDate({ year: 2026, month: 7, day: 25 })
    booking.setSlot(slot as never)
    expect(booking.selectedSlot).not.toBeNull()

    booking.addVariant(5)
    expect(booking.selectedSlot).toBeNull()
    expect(booking.selectedDate).toBeNull()

    booking.setDate({ year: 2026, month: 7, day: 25 })
    booking.setSlot(slot as never)
    booking.removeVariant(5)
    expect(booking.selectedSlot).toBeNull()
  })

  /** A no-op at the cap must not silently throw away the client's chosen time. */
  it('keeps the chosen time when an add is refused at the cap', () => {
    const booking = useBookingStore()
    const slot = { startTime: { hour: 14, minute: 0 }, endTime: { hour: 15, minute: 0 } }

    for (let i = 0; i < MAX_PER_VARIANT; i++) booking.addVariant(5)
    booking.setDate({ year: 2026, month: 7, day: 25 })
    booking.setSlot(slot as never)

    booking.addVariant(5)

    expect(booking.selectedSlot).not.toBeNull()
    expect(booking.countOf(5)).toBe(MAX_PER_VARIANT)
  })

  it('binding to a different shop discards a repeated selection', () => {
    const booking = useBookingStore()

    booking.bindToShop('11111111')
    booking.addVariant(5)
    booking.addVariant(5)
    booking.bindToShop('22222222')

    expect(booking.selectedVariantIds).toEqual([])
  })
})

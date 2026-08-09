import { defineStore } from 'pinia'
import type { Slot } from '~/types/api/client'
import type { CalendarDate } from '~/lib/wire'
import { MAX_PER_VARIANT } from '~/lib/booking'

/**
 * The in-progress booking: which variants, which day, which slot.
 *
 * Memory only, like every other user-scoped store here. Kept separate from
 * `stores/client.ts` because that store holds identity and the shop cache —
 * long-lived things — whereas this is scratch state for one flow that must be
 * thrown away aggressively (see `bindToShop`).
 */
export const useBookingStore = defineStore('booking', () => {
  /** Which shop the current selection belongs to. */
  const shopRef = ref<string | null>(null)

  /**
   * The chosen variants as a **bag, not a set**: an id repeated n times is that
   * variant booked n times.
   *
   * This is the wire shape. `serviceVariantIds` goes to the slot search and the
   * booking call verbatim, and the server sizes and prices the appointment by
   * summing one contract per entry — so two 30-minute haircuts are two entries
   * and a 60-minute slot, with no quantity field anywhere in between.
   */
  const selectedVariantIds = ref<number[]>([])
  const selectedDate = ref<CalendarDate | null>(null)
  const selectedSlot = ref<Slot | null>(null)

  const hasServices = computed(() => selectedVariantIds.value.length > 0)
  const isComplete = computed(() => hasServices.value && selectedSlot.value !== null)

  const clearTime = () => {
    selectedDate.value = null
    selectedSlot.value = null
  }

  const reset = () => {
    selectedVariantIds.value = []
    clearTime()
  }

  /**
   * Point the store at a shop, discarding any selection made at a different
   * one. Without this a client who opens salon A, picks services, then follows
   * a link to salon B would carry A's variant ids into B's booking — where they
   * would either 404 or, worse, resolve to unrelated services.
   */
  const bindToShop = (ref_: string) => {
    if (shopRef.value === ref_) return
    shopRef.value = ref_
    reset()
  }

  /** How many times this variant is currently booked. */
  const countOf = (variantId: number) =>
    selectedVariantIds.value.filter((id) => id === variantId).length

  /** Whether another of this variant would still be within the cap. */
  const canAdd = (variantId: number) => countOf(variantId) < MAX_PER_VARIANT

  /**
   * Add one of a variant, discarding the chosen day and time.
   *
   * The discard is not tidiness. `available-slots/search` returns slots already
   * sized for the *combined* duration of the selection, so a time picked for a
   * 45-minute booking is meaningless once the booking becomes 75 minutes — the
   * slot may now overlap the next appointment. Forcing a re-pick is the only
   * correct behaviour, and it applies just as much to a second copy of a
   * variant already chosen as to a different one.
   *
   * At the cap this is a no-op rather than an error: the plus button is already
   * disabled there, so reaching it means a stale tap, and refusing quietly is
   * better than throwing on one.
   */
  const addVariant = (variantId: number) => {
    if (!canAdd(variantId)) return
    selectedVariantIds.value = [...selectedVariantIds.value, variantId]
    clearTime()
  }

  /**
   * Remove ONE occurrence — the last, so removing from a repeated line does not
   * disturb the order of anything before it.
   */
  const removeVariant = (variantId: number) => {
    const last = selectedVariantIds.value.lastIndexOf(variantId)
    if (last === -1) return
    selectedVariantIds.value = selectedVariantIds.value.filter((_, i) => i !== last)
    clearTime()
  }

  /**
   * Add one if there are none, drop them all if there are.
   *
   * The plain on/off gesture, kept for the controls that are checkboxes rather
   * than steppers. Quantity is reached through `addVariant` / `removeVariant`.
   */
  const toggleVariant = (variantId: number) => {
    if (countOf(variantId) > 0) {
      selectedVariantIds.value = selectedVariantIds.value.filter((id) => id !== variantId)
      clearTime()
      return
    }
    addVariant(variantId)
  }

  /**
   * Every variant is an independent choice — including two variants of the
   * same service, and including the same variant twice.
   *
   * This used to swap: picking a second variant of a service replaced the
   * first, on the assumption that a service is booked once. It is not. A client
   * booking a haircut and a beard trim at the same shop is ordinary, and so is
   * booking two variants of one service in a single visit — or the same variant
   * twice. `serviceVariantIds` is a flat list all the way down — the slot search
   * and the booking call both take one — so nothing below this needs to know a
   * service was repeated.
   */
  const clearServiceVariants = (serviceVariantIds: number[]) => {
    selectedVariantIds.value = selectedVariantIds.value.filter(
      (id) => !serviceVariantIds.includes(id),
    )
    clearTime()
  }

  const isSelected = (variantId: number) => selectedVariantIds.value.includes(variantId)

  const setDate = (date: CalendarDate | null) => {
    selectedDate.value = date
    // A slot belongs to a day; changing the day always invalidates it.
    selectedSlot.value = null
  }

  const setSlot = (slot: Slot | null) => {
    selectedSlot.value = slot
  }

  return {
    shopRef,
    selectedVariantIds,
    selectedDate,
    selectedSlot,
    hasServices,
    isComplete,
    bindToShop,
    addVariant,
    removeVariant,
    toggleVariant,
    clearServiceVariants,
    countOf,
    canAdd,
    isSelected,
    setDate,
    setSlot,
    clearTime,
    reset,
  }
})

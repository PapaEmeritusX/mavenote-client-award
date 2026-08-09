import { describe, it, expect } from 'vitest'
import {
  normalizeSlot,
  normalizeAvailability,
  normalizeAppointment,
} from '~/composables/client/normalize'

describe('normalizeSlot', () => {
  it('converts the array wire form into domain types', () => {
    const slot = normalizeSlot({
      date: [2026, 7, 25],
      startTime: [14, 0],
      endTime: [14, 30],
      available: true,
      durationMinutes: 30,
      formattedTime: '14:00 - 14:30',
    })

    expect(slot.date).toEqual({ year: 2026, month: 7, day: 25 })
    expect(slot.startTime).toEqual({ hour: 14, minute: 0 })
    expect(slot.endTime).toEqual({ hour: 14, minute: 30 })
    expect(slot.formattedTime).toBe('14:00 - 14:30')
  })
})

describe('normalizeAvailability', () => {
  it('renames dailyAvailability to days and normalizes nested slots', () => {
    const month = normalizeAvailability({
      year: 2026,
      month: 7,
      totalAvailableDays: 1,
      totalSlots: 1,
      dailyAvailability: [
        {
          date: [2026, 7, 25],
          isShopClosed: false,
          totalSlotsAvailable: 1,
          slots: [
            {
              date: [2026, 7, 25],
              startTime: [14, 0],
              endTime: [14, 30],
              available: true,
              durationMinutes: 30,
              formattedTime: '14:00 - 14:30',
            },
          ],
        },
      ],
    })

    expect(month.days).toHaveLength(1)
    expect(month.days[0]!.date).toEqual({ year: 2026, month: 7, day: 25 })
    expect(month.days[0]!.slots[0]!.startTime).toEqual({ hour: 14, minute: 0 })
  })

  it('handles a closed day with no slots', () => {
    const month = normalizeAvailability({
      year: 2026,
      month: 7,
      totalAvailableDays: 0,
      totalSlots: 0,
      dailyAvailability: [
        { date: [2026, 7, 26], isShopClosed: true, totalSlotsAvailable: 0, slots: [] },
      ],
    })

    expect(month.days[0]!.isShopClosed).toBe(true)
    expect(month.days[0]!.slots).toEqual([])
  })
})

describe('normalizeAppointment', () => {
  it('converts the ISO string wire form into domain types', () => {
    const appt = normalizeAppointment({
      appointmentId: 987,
      confirmationCode: 'A1B2C3D4',
      status: 'CONFIRMED',
      shopExternalId: '1111',
      shopName: 'Barber One',
      appointmentDate: '2026-07-25',
      startTime: '14:00:00',
      endTime: '14:45:00',
      totalDurationMinutes: 45,
      totalPrice: 150000,
      services: [{ variantName: 'Классическая', price: 150000, durationMinutes: 45 }],
      notes: null,
      cancellationReason: null,
      canCancel: true,
      canReschedule: true,
    })

    expect(appt.date).toEqual({ year: 2026, month: 7, day: 25 })
    expect(appt.startTime).toEqual({ hour: 14, minute: 0 })
    expect(appt.endTime).toEqual({ hour: 14, minute: 45 })
    expect(appt.canCancel).toBe(true)
  })
})

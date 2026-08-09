import { describe, it, expect } from 'vitest'
import {
  displayStatus,
  toneOf,
  showsCancellationReason,
  variantIdsOf,
  groupedServices,
  isLive,
  hasOpenActions,
  rescheduleBlockedReason,
  cancelBlockedReason,
  wasModified,
} from '~/lib/appointments'
import type { ClientAppointment } from '~/types/api/client'

const appointment = (over: Partial<ClientAppointment> = {}): ClientAppointment => ({
  appointmentId: 987,
  confirmationCode: 'A1B2C3D4',
  status: 'CONFIRMED',
  shopExternalId: '1111',
  shopName: 'Barber One',
  date: { year: 2026, month: 7, day: 25 },
  startTime: { hour: 14, minute: 0 },
  endTime: { hour: 14, minute: 45 },
  totalDurationMinutes: 45,
  totalPrice: 150_000,
  services: [{ variantId: 12, variantName: 'Классическая', price: 150_000, durationMinutes: 45 }],
  notes: null,
  cancellationReason: null,
  canCancel: true,
  canReschedule: true,
  createdAt: null,
  updatedAt: null,
  reschedulesRemaining: 2,
  maxReschedules: 2,
  cancelDeadline: null,
  rescheduleDeadline: null,
  timezone: 'Asia/Tashkent',
  ...over,
})

describe('displayStatus', () => {
  it('presents SCHEDULED as CONFIRMED', () => {
    // Merchant-created rows and older bookings carry SCHEDULED; the API doc is
    // explicit that a client must not see the difference.
    expect(displayStatus('SCHEDULED')).toBe('CONFIRMED')
  })

  it('leaves every other status alone', () => {
    for (const status of ['PENDING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED'] as const) {
      expect(displayStatus(status)).toBe(status)
    }
  })
})

describe('toneOf', () => {
  it('treats SCHEDULED exactly like CONFIRMED', () => {
    expect(toneOf('SCHEDULED')).toBe(toneOf('CONFIRMED'))
  })

  it('marks a held request as waiting', () => {
    expect(toneOf('PENDING')).toBe('waiting')
  })

  it('marks a started visit as active', () => {
    expect(toneOf('IN_PROGRESS')).toBe('active')
  })

  it('closes out finished and cancelled bookings', () => {
    expect(toneOf('COMPLETED')).toBe('closed')
    expect(toneOf('CANCELLED')).toBe('closed')
    expect(toneOf('NO_SHOW')).toBe('closed')
    expect(toneOf('RESCHEDULED')).toBe('closed')
  })
})

describe('showsCancellationReason', () => {
  it('shows it on a cancelled booking that has one', () => {
    expect(showsCancellationReason(appointment({ status: 'CANCELLED', cancellationReason: 'Заболел' }))).toBe(true)
  })

  it('stays quiet when cancelled without a reason', () => {
    expect(showsCancellationReason(appointment({ status: 'CANCELLED' }))).toBe(false)
  })

  it('never shows it on a live booking', () => {
    expect(showsCancellationReason(appointment({ cancellationReason: 'stale' }))).toBe(false)
  })
})

describe('variantIdsOf', () => {
  it('reads the ids a reschedule search needs', () => {
    const a = appointment({
      services: [
        { variantId: 12, variantName: 'A', price: 1, durationMinutes: 30 },
        { variantId: 15, variantName: 'B', price: 2, durationMinutes: 15 },
      ],
    })
    expect(variantIdsOf(a)).toEqual([12, 15])
  })

  /**
   * De-duplicating would search for a slot a third of the length the client
   * booked, and the reschedule would overlap whatever follows it.
   */
  it('keeps repeats, because the reschedule must be sized for all of them', () => {
    const a = appointment({
      services: [
        { variantId: 12, variantName: 'A', price: 1, durationMinutes: 30 },
        { variantId: 12, variantName: 'A', price: 1, durationMinutes: 30 },
        { variantId: 12, variantName: 'A', price: 1, durationMinutes: 30 },
      ],
    })
    expect(variantIdsOf(a)).toEqual([12, 12, 12])
  })
})

describe('groupedServices', () => {
  /** `services[]` is one entry per contract, so repeats arrive as repeats. */
  it('collapses a repeated service into one line with a quantity', () => {
    const a = appointment({
      services: [
        { variantId: 12, variantName: 'Классическая', price: 50_000, durationMinutes: 45 },
        { variantId: 12, variantName: 'Классическая', price: 50_000, durationMinutes: 45 },
        { variantId: 12, variantName: 'Классическая', price: 50_000, durationMinutes: 45 },
      ],
    })

    const grouped = groupedServices(a)
    expect(grouped).toHaveLength(1)
    expect(grouped[0]!.quantity).toBe(3)
  })

  it('keeps price and duration per unit', () => {
    const a = appointment({
      services: [
        { variantId: 12, variantName: 'A', price: 50_000, durationMinutes: 45 },
        { variantId: 12, variantName: 'A', price: 50_000, durationMinutes: 45 },
      ],
    })

    expect(groupedServices(a)[0]).toMatchObject({ price: 50_000, durationMinutes: 45, quantity: 2 })
  })

  it('gives a single booking a quantity of one', () => {
    expect(groupedServices(appointment())).toHaveLength(1)
    expect(groupedServices(appointment())[0]!.quantity).toBe(1)
  })

  it('keeps different variants apart, in the order the master sent them', () => {
    const a = appointment({
      services: [
        { variantId: 15, variantName: 'B', price: 2, durationMinutes: 15 },
        { variantId: 12, variantName: 'A', price: 1, durationMinutes: 30 },
        { variantId: 15, variantName: 'B', price: 2, durationMinutes: 15 },
      ],
    })

    expect(groupedServices(a).map((s) => [s.variantId, s.quantity])).toEqual([
      [15, 2],
      [12, 1],
    ])
  })

  /**
   * The name, price and duration are frozen at booking time. Two lines sharing
   * a catalog id but disagreeing on the snapshot are not the same purchase, and
   * merging them would misreport what was paid.
   */
  it('does not merge one variant id carrying different snapshots', () => {
    const a = appointment({
      services: [
        { variantId: 12, variantName: 'A', price: 50_000, durationMinutes: 45 },
        { variantId: 12, variantName: 'A', price: 60_000, durationMinutes: 45 },
      ],
    })

    expect(groupedServices(a)).toHaveLength(2)
  })

  it('is empty for an appointment carrying no services', () => {
    expect(groupedServices(appointment({ services: [] }))).toEqual([])
  })

  /** The card keys its list on this tuple; a collision would duplicate keys. */
  it('produces one entry per distinct snapshot, so keys cannot collide', () => {
    const a = appointment({
      services: [
        { variantId: 12, variantName: 'A', price: 1, durationMinutes: 30 },
        { variantId: 12, variantName: 'A', price: 1, durationMinutes: 30 },
        { variantId: 15, variantName: 'B', price: 2, durationMinutes: 15 },
      ],
    })

    const keys = groupedServices(a).map(
      (s) => `${s.variantId} ${s.variantName} ${s.price} ${s.durationMinutes}`,
    )
    expect(new Set(keys).size).toBe(keys.length)
  })
})

const DEADLINE = { date: { year: 2026, month: 7, day: 29 }, time: { hour: 14, minute: 0 } }

describe('isLive', () => {
  it('is true while the booking can still be acted on', () => {
    expect(isLive('PENDING')).toBe(true)
    expect(isLive('CONFIRMED')).toBe(true)
    expect(isLive('SCHEDULED')).toBe(true)
  })

  it('is false once it is closed or under way', () => {
    expect(isLive('IN_PROGRESS')).toBe(false)
    expect(isLive('COMPLETED')).toBe(false)
    expect(isLive('CANCELLED')).toBe(false)
    expect(isLive('NO_SHOW')).toBe(false)
  })
})

describe('hasOpenActions', () => {
  it('offers the bar while both actions are open', () => {
    expect(hasOpenActions(appointment({ canCancel: true, canReschedule: true }))).toBe(true)
  })

  it('still offers it when only one survives, so the other can explain itself', () => {
    expect(hasOpenActions(appointment({ canCancel: true, canReschedule: false }))).toBe(true)
    expect(hasOpenActions(appointment({ canCancel: false, canReschedule: true }))).toBe(true)
  })

  /*
   * The History bug. A booking whose time simply passed is never marked
   * complete, so it keeps CONFIRMED and stays "live" — it drops out of
   * `upcoming` on its own and turns up under `history` unchanged. Gating the bar
   * on status alone therefore put Reschedule and Cancel on every one of them.
   */
  it('offers nothing on a past booking still labelled CONFIRMED', () => {
    const past = appointment({ status: 'CONFIRMED', canCancel: false, canReschedule: false })
    expect(isLive(past.status)).toBe(true)
    expect(hasOpenActions(past)).toBe(false)
  })

  it('offers nothing once the booking is closed, whatever the flags claim', () => {
    for (const status of ['COMPLETED', 'CANCELLED', 'NO_SHOW', 'IN_PROGRESS'] as const) {
      expect(hasOpenActions(appointment({ status, canCancel: true, canReschedule: true }))).toBe(
        false,
      )
    }
  })
})

describe('rescheduleBlockedReason', () => {
  it('is null when the server allows the move', () => {
    expect(rescheduleBlockedReason(appointment({ canReschedule: true }))).toBeNull()
  })

  it('names the pending case, which no amount of waiting fixes', () => {
    // The server refuses on status (CLNB_4_7), not timing, so the way out is
    // cancel and rebook — the button cannot become live by itself.
    expect(
      rescheduleBlockedReason(appointment({ status: 'PENDING', canReschedule: false })),
    ).toEqual({ kind: 'reschedulePending' })
  })

  it('blames the cap rather than the clock when no moves are left', () => {
    expect(
      rescheduleBlockedReason(
        appointment({
          canReschedule: false,
          reschedulesRemaining: 0,
          maxReschedules: 2,
          rescheduleDeadline: DEADLINE,
        }),
      ),
    ).toEqual({ kind: 'reschedulesUsedUp' })
  })

  it('blames the clock when moves remain but the window shut', () => {
    expect(
      rescheduleBlockedReason(
        appointment({
          canReschedule: false,
          reschedulesRemaining: 2,
          maxReschedules: 2,
          rescheduleDeadline: DEADLINE,
        }),
      ),
    ).toEqual({ kind: 'rescheduleClosed', at: DEADLINE })
  })

  it('falls back to a generic refusal when the server explains nothing', () => {
    expect(
      rescheduleBlockedReason(
        appointment({ canReschedule: false, maxReschedules: 0, rescheduleDeadline: null }),
      ),
    ).toEqual({ kind: 'blocked' })
  })
})

describe('cancelBlockedReason', () => {
  it('is null when the server allows it', () => {
    expect(cancelBlockedReason(appointment({ canCancel: true }))).toBeNull()
  })

  it('names the deadline that closed it', () => {
    expect(
      cancelBlockedReason(appointment({ canCancel: false, cancelDeadline: DEADLINE })),
    ).toEqual({ kind: 'cancelClosed', at: DEADLINE })
  })

  it('falls back when there is no deadline to point at', () => {
    expect(
      cancelBlockedReason(appointment({ canCancel: false, cancelDeadline: null })),
    ).toEqual({ kind: 'blocked' })
  })
})

describe('wasModified', () => {
  const made = { date: { year: 2026, month: 7, day: 20 }, time: { hour: 9, minute: 15 } }

  it('is false when nothing has happened since booking', () => {
    // Equal stamps are the API's only "untouched" signal — there is no flag —
    // so this must not invent an edit.
    expect(wasModified(appointment({ createdAt: made, updatedAt: made }))).toBe(false)
  })

  it('is true once anything changed', () => {
    expect(
      wasModified(
        appointment({
          createdAt: made,
          updatedAt: { date: { year: 2026, month: 7, day: 21 }, time: { hour: 11, minute: 3 } },
        }),
      ),
    ).toBe(true)
  })

  it('is false when the stamps are missing entirely', () => {
    expect(wasModified(appointment({ createdAt: null, updatedAt: null }))).toBe(false)
  })
})

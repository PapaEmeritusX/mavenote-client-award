import { parseWireDate, parseWireTime, parseWireDateTime } from '~/lib/wire'
import type {
  AvailabilityMonth,
  AvailabilityResponseWire,
  ClientAppointment,
  ClientAppointmentWire,
  DailyAvailability,
  DailyAvailabilityWire,
  Slot,
  SlotWire,
} from '~/types/api/client'

/**
 * Wire → domain. Called at the API boundary so that array-shaped dates never
 * reach a component.
 */

export function normalizeSlot(s: SlotWire): Slot {
  return {
    date: parseWireDate(s.date),
    startTime: parseWireTime(s.startTime),
    endTime: parseWireTime(s.endTime),
    available: s.available,
    durationMinutes: s.durationMinutes,
    formattedTime: s.formattedTime,
    // Older responses predate smart slots; absent means "not ranked", which
    // suggestedSlots() treats as "nothing suggested" and falls back to all.
    recommended: s.recommended ?? false,
  }
}

export function normalizeDay(d: DailyAvailabilityWire): DailyAvailability {
  return {
    date: parseWireDate(d.date),
    isShopClosed: d.isShopClosed,
    totalSlotsAvailable: d.totalSlotsAvailable,
    smartSlotsAvailable: d.smartSlotsAvailable ?? 0,
    slots: (d.slots ?? []).map(normalizeSlot),
  }
}

export function normalizeAvailability(r: AvailabilityResponseWire): AvailabilityMonth {
  return {
    year: r.year,
    month: r.month,
    totalAvailableDays: r.totalAvailableDays,
    totalSlots: r.totalSlots,
    days: (r.dailyAvailability ?? []).map(normalizeDay),
  }
}

export function normalizeAppointment(a: ClientAppointmentWire): ClientAppointment {
  return {
    appointmentId: a.appointmentId,
    confirmationCode: a.confirmationCode,
    status: a.status,
    shopExternalId: a.shopExternalId,
    shopPublicCode: a.shopPublicCode ?? '',
    shopName: a.shopName,
    date: parseWireDate(a.appointmentDate),
    startTime: parseWireTime(a.startTime),
    endTime: parseWireTime(a.endTime),
    totalDurationMinutes: a.totalDurationMinutes,
    totalPrice: a.totalPrice,
    services: a.services ?? [],
    notes: a.notes,
    cancellationReason: a.cancellationReason,
    canCancel: a.canCancel,
    canReschedule: a.canReschedule,
    // Clamped server-side already, but a master can lower the cap below what a
    // client has used; `?? 0` keeps an older backend from yielding NaN here.
    reschedulesRemaining: a.reschedulesRemaining ?? 0,
    maxReschedules: a.maxReschedules ?? 0,
    cancelDeadline: parseWireDateTime(a.cancelDeadline),
    rescheduleDeadline: parseWireDateTime(a.rescheduleDeadline),
    timezone: a.timezone ?? '',
    createdAt: parseWireDateTime(a.createdAt),
    updatedAt: parseWireDateTime(a.updatedAt),
  }
}

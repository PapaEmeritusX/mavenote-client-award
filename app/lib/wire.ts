/**
 * The client API is not uniform about date/time encoding:
 *
 *   availability  →  "date": [2026,7,25], "startTime": [14,0]
 *   appointments  →  "appointmentDate": "2026-07-25", "startTime": "14:00:00"
 *
 * Jackson also drops trailing zero components, so a LocalTime with seconds
 * arrives as [14,30,15] rather than [14,30]. Requests always take ISO strings.
 *
 * Every parser here accepts BOTH forms, so if the backend later normalizes to
 * ISO everywhere, nothing in the app changes.
 */

/** Calendar date with a 1-based month, matching the wire format. */
export interface CalendarDate {
  year: number
  month: number
  day: number
}

export interface TimeOfDay {
  hour: number
  minute: number
}

export type WireDate = [number, number, number] | string
export type WireTime = [number, number] | [number, number, number] | string

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/
const ISO_TIME = /^(\d{1,2}):(\d{2})/

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function parseWireDate(value: WireDate): CalendarDate {
  if (Array.isArray(value) && value.length === 3) {
    const [year, month, day] = value
    if (Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day)) {
      return { year, month, day }
    }
  }

  if (typeof value === 'string') {
    const m = ISO_DATE.exec(value)
    if (m) {
      return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
    }
  }

  throw new TypeError(`Unrecognized wire date: ${JSON.stringify(value)}`)
}

export function parseWireTime(value: WireTime): TimeOfDay {
  if (Array.isArray(value) && value.length >= 2) {
    const [hour, minute] = value
    if (Number.isFinite(hour) && Number.isFinite(minute)) {
      return { hour, minute }
    }
  }

  if (typeof value === 'string') {
    const m = ISO_TIME.exec(value)
    if (m) {
      return { hour: Number(m[1]), minute: Number(m[2]) }
    }
  }

  throw new TypeError(`Unrecognized wire time: ${JSON.stringify(value)}`)
}

export function dateToCalendarDate(d: Date): CalendarDate {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }
}

export function calendarDateToDate(d: CalendarDate): Date {
  return new Date(d.year, d.month - 1, d.day, 0, 0, 0, 0)
}

/**
 * Always uses LOCAL calendar components. Using toISOString() here would shift
 * the date by a day for users east or west of UTC, silently booking the wrong
 * day.
 */
export function toWireDate(value: CalendarDate | Date): string {
  const d = value instanceof Date ? dateToCalendarDate(value) : value
  return `${d.year}-${pad2(d.month)}-${pad2(d.day)}`
}

export function toWireTime(t: TimeOfDay): string {
  return `${pad2(t.hour)}:${pad2(t.minute)}:00`
}

export function formatTimeOfDay(t: TimeOfDay): string {
  return `${pad2(t.hour)}:${pad2(t.minute)}`
}

/**
 * A wall-clock instant with no zone attached.
 *
 * The deadline fields arrive as `"2026-07-29T14:00:00"` — the salon's local
 * time, with no offset and no `Z`. Handing that to `new Date()` would resolve
 * it against the *device* clock, which is wrong for a client who is
 * travelling, and silently right the rest of the time — the worst kind of bug.
 * Keeping it as separate date and time parts means nothing can quietly
 * reinterpret it, and the appointment's own `timezone` names the zone these
 * belong to when a real conversion is ever needed.
 */
export interface LocalDateTime {
  date: CalendarDate
  time: TimeOfDay
}

/** `null` passes through: a null deadline means the action is not deadline-governed. */
export function parseWireDateTime(value: string | null | undefined): LocalDateTime | null {
  if (!value) return null
  const [datePart, timePart] = value.split('T')
  if (!datePart || !timePart) return null
  return { date: parseWireDate(datePart), time: parseWireTime(timePart) }
}

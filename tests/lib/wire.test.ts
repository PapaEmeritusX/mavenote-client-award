import { describe, it, expect } from 'vitest'
import {
  parseWireDate,
  parseWireTime,
  toWireDate,
  toWireTime,
  calendarDateToDate,
  dateToCalendarDate,
  formatTimeOfDay,
  parseWireDateTime,
} from '~/lib/wire'

describe('parseWireDate', () => {
  it('parses the array form used by availability responses', () => {
    expect(parseWireDate([2026, 7, 25])).toEqual({ year: 2026, month: 7, day: 25 })
  })

  it('treats the array month as 1-based, not a JS month index', () => {
    // [2026,1,1] is 1 January, not 1 February.
    expect(parseWireDate([2026, 1, 1])).toEqual({ year: 2026, month: 1, day: 1 })
  })

  it('parses the ISO string form used by appointment responses', () => {
    expect(parseWireDate('2026-07-25')).toEqual({ year: 2026, month: 7, day: 25 })
  })

  it('ignores a time suffix on an ISO string', () => {
    expect(parseWireDate('2026-07-25T14:00:00')).toEqual({ year: 2026, month: 7, day: 25 })
  })

  it('throws on an unusable value', () => {
    expect(() => parseWireDate('nope' as never)).toThrow(/wire date/i)
    expect(() => parseWireDate([2026, 7] as never)).toThrow(/wire date/i)
  })
})

describe('parseWireTime', () => {
  it('parses the two-element array form', () => {
    expect(parseWireTime([14, 0])).toEqual({ hour: 14, minute: 0 })
  })

  it('parses the three-element array form Jackson emits when seconds are non-zero', () => {
    expect(parseWireTime([14, 30, 15])).toEqual({ hour: 14, minute: 30 })
  })

  it('parses the "HH:mm:ss" string form', () => {
    expect(parseWireTime('14:00:00')).toEqual({ hour: 14, minute: 0 })
  })

  it('parses the "HH:mm" string form', () => {
    expect(parseWireTime('09:05')).toEqual({ hour: 9, minute: 5 })
  })

  it('throws on an unusable value', () => {
    expect(() => parseWireTime('half past two' as never)).toThrow(/wire time/i)
  })
})

describe('toWireDate', () => {
  it('zero-pads month and day', () => {
    expect(toWireDate({ year: 2026, month: 7, day: 5 })).toBe('2026-07-05')
  })

  it('uses local calendar components, not UTC', () => {
    // A Date at local midnight on 1 January would shift to the previous year
    // under toISOString() in any timezone east of UTC. It must not.
    const d = new Date(2026, 0, 1, 0, 0, 0)
    expect(toWireDate(d)).toBe('2026-01-01')
  })
})

describe('toWireTime', () => {
  it('emits HH:mm:ss with zero seconds', () => {
    expect(toWireTime({ hour: 9, minute: 5 })).toBe('09:05:00')
  })
})

describe('round trips', () => {
  it('survives CalendarDate -> Date -> CalendarDate', () => {
    const original = { year: 2026, month: 7, day: 25 }
    expect(dateToCalendarDate(calendarDateToDate(original))).toEqual(original)
  })

  it('builds a Date at local midnight', () => {
    const d = calendarDateToDate({ year: 2026, month: 7, day: 25 })
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(6) // 0-based
    expect(d.getDate()).toBe(25)
    expect(d.getHours()).toBe(0)
  })
})

describe('formatTimeOfDay', () => {
  it('renders HH:mm', () => {
    expect(formatTimeOfDay({ hour: 9, minute: 5 })).toBe('09:05')
  })
})

describe('parseWireDateTime', () => {
  it('splits a zone-less deadline into date and time parts', () => {
    expect(parseWireDateTime('2026-07-29T14:00:00')).toEqual({
      date: { year: 2026, month: 7, day: 29 },
      time: { hour: 14, minute: 0 },
    })
  })

  it('passes null through — a null deadline is not deadline-governed', () => {
    // A PENDING request can be withdrawn right up to the slot, so the server
    // sends no cancel deadline. That is not missing data.
    expect(parseWireDateTime(null)).toBeNull()
    expect(parseWireDateTime(undefined)).toBeNull()
    expect(parseWireDateTime('')).toBeNull()
  })

  it('rejects a value that is not a date-time', () => {
    expect(parseWireDateTime('2026-07-29')).toBeNull()
  })
})

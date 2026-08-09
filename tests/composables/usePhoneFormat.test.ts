import { describe, it, expect } from 'vitest'
import { formatPhoneForDisplay, formatPhoneInput } from '~/composables/usePhoneFormat'

describe('formatPhoneForDisplay', () => {
  it('formats a bare Uzbek number', () => {
    expect(formatPhoneForDisplay('998901234567')).toContain('90')
  })

  it('returns an empty string for empty input', () => {
    expect(formatPhoneForDisplay('')).toBe('')
    expect(formatPhoneForDisplay(null)).toBe('')
    expect(formatPhoneForDisplay(undefined)).toBe('')
  })
})

describe('formatPhoneInput', () => {
  it('is stable when applied twice', () => {
    // The input handler reformats on every keystroke; a non-idempotent
    // formatter makes the caret jump.
    const once = formatPhoneInput('+998901234567')
    expect(formatPhoneInput(once)).toBe(once)
  })
})

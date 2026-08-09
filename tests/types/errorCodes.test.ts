import { describe, it, expect } from 'vitest'
import {
  CLIENT_ERROR_CODES,
  isClientErrorCode,
  i18nKeyForCode,
} from '~/types/api/errorCodes'

describe('CLIENT_ERROR_CODES', () => {
  it('covers every code documented in the client booking API', () => {
    expect([...CLIENT_ERROR_CODES].sort()).toEqual(
      [
        'APPT_2_1', 'APPT_3_1', 'APPT_3_5', 'APPT_3_6', 'APPT_3_8',
        'CLNB_1_1', 'CLNB_1_2', 'CLNB_1_3', 'CLNB_1_4', 'CLNB_1_5',
        'CLNB_2_1', 'CLNB_2_2',
        'CLNB_3_1', 'CLNB_3_2', 'CLNB_3_3', 'CLNB_3_4',
        'CLNB_4_1', 'CLNB_4_2', 'CLNB_4_3', 'CLNB_4_4',
        'CLNB_4_5', 'CLNB_4_6', 'CLNB_4_7',
      ].sort(),
    )
  })

  it('has no duplicates', () => {
    expect(new Set(CLIENT_ERROR_CODES).size).toBe(CLIENT_ERROR_CODES.length)
  })
})

describe('isClientErrorCode', () => {
  it('accepts a known code', () => {
    expect(isClientErrorCode('CLNB_2_1')).toBe(true)
  })

  it('rejects anything else', () => {
    expect(isClientErrorCode('CLNB_9_9')).toBe(false)
    expect(isClientErrorCode('')).toBe(false)
    expect(isClientErrorCode(undefined)).toBe(false)
    expect(isClientErrorCode(500)).toBe(false)
  })
})

describe('i18nKeyForCode', () => {
  it('namespaces a known code under errors.', () => {
    expect(i18nKeyForCode('CLNB_2_1')).toBe('errors.CLNB_2_1')
  })

  it('falls back for an unknown code', () => {
    expect(i18nKeyForCode('SOMETHING_NEW')).toBe('errors.unknown')
  })

  it('falls back for a missing code', () => {
    expect(i18nKeyForCode(null)).toBe('errors.unknown')
    expect(i18nKeyForCode(undefined)).toBe('errors.unknown')
  })
})

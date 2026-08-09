import { describe, it, expect } from 'vitest'
import { validateProfile, NAME_MAX_LENGTH } from '~/lib/profileForm'

describe('validateProfile', () => {
  it('accepts a first name on its own', () => {
    const result = validateProfile({ firstName: 'Ali', lastName: '' })
    expect(result).toEqual({ ok: true, body: { firstName: 'Ali', lastName: null } })
  })

  it('accepts both names', () => {
    const result = validateProfile({ firstName: 'Ali', lastName: 'Valiyev' })
    expect(result).toEqual({ ok: true, body: { firstName: 'Ali', lastName: 'Valiyev' } })
  })

  it('trims both names', () => {
    const result = validateProfile({ firstName: '  Ali  ', lastName: '  Valiyev  ' })
    expect(result).toEqual({ ok: true, body: { firstName: 'Ali', lastName: 'Valiyev' } })
  })

  it('sends a blank last name as null, not an empty string', () => {
    // The backend stores blank as null. Sending '' leaves the client and the
    // server disagreeing about what was saved until the next GET /me.
    const result = validateProfile({ firstName: 'Ali', lastName: '   ' })
    expect(result).toEqual({ ok: true, body: { firstName: 'Ali', lastName: null } })
  })

  it('rejects a missing first name', () => {
    expect(validateProfile({ firstName: '', lastName: '' })).toEqual({
      ok: false,
      field: 'firstName',
      error: 'onboarding.firstNameRequired',
    })
  })

  it('rejects a first name that is only whitespace', () => {
    expect(validateProfile({ firstName: '   ', lastName: '' })).toEqual({
      ok: false,
      field: 'firstName',
      error: 'onboarding.firstNameRequired',
    })
  })

  it('rejects a first name over the backend limit', () => {
    expect(validateProfile({ firstName: 'a'.repeat(NAME_MAX_LENGTH + 1), lastName: '' })).toEqual({
      ok: false,
      field: 'firstName',
      error: 'onboarding.nameTooLong',
    })
  })

  it('rejects a last name over the backend limit', () => {
    expect(validateProfile({ firstName: 'Ali', lastName: 'a'.repeat(NAME_MAX_LENGTH + 1) })).toEqual({
      ok: false,
      field: 'lastName',
      error: 'onboarding.nameTooLong',
    })
  })

  it('accepts a name exactly at the limit', () => {
    // The cap is inclusive on the backend (<=100), so the boundary must pass
    // rather than trip the backstop message.
    const name = 'a'.repeat(NAME_MAX_LENGTH)
    expect(validateProfile({ firstName: name, lastName: '' })).toEqual({
      ok: true,
      body: { firstName: name, lastName: null },
    })
  })

  it('measures length after trimming', () => {
    // Otherwise padding a name to 101 characters with spaces would be
    // rejected even though what we send is well under the limit.
    const padded = ` ${'a'.repeat(NAME_MAX_LENGTH)} `
    expect(validateProfile({ firstName: padded, lastName: '' })).toEqual({
      ok: true,
      body: { firstName: 'a'.repeat(NAME_MAX_LENGTH), lastName: null },
    })
  })
})

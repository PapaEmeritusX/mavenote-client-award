import { describe, expect, it } from 'vitest'
import { parseStoredLocale, resolveLocale, storedLocaleFor } from '~/lib/localePreference'

const ME = 'client-aaa'

describe('parseStoredLocale', () => {
  it('accepts a well-formed preference', () => {
    expect(parseStoredLocale({ id: ME, locale: 'uz' })).toEqual({ id: ME, locale: 'uz' })
  })

  it('normalizes a regioned tag the way the rest of the app does', () => {
    expect(parseStoredLocale({ id: ME, locale: 'ru-RU' })?.locale).toBe('ru')
  })

  /**
   * A cookie is attacker-editable and outlives deploys, so nothing in it is
   * trusted — a locale we no longer ship must read as "nothing stored" rather
   * than reach `setLocale` and fail to resolve a message file.
   */
  it('rejects anything it does not recognize', () => {
    expect(parseStoredLocale(null)).toBeNull()
    expect(parseStoredLocale('ru')).toBeNull()
    expect(parseStoredLocale({ id: ME })).toBeNull()
    expect(parseStoredLocale({ locale: 'ru' })).toBeNull()
    expect(parseStoredLocale({ id: '', locale: 'ru' })).toBeNull()
    expect(parseStoredLocale({ id: ME, locale: 'de' })).toBeNull()
    expect(parseStoredLocale({ id: 42, locale: 'ru' })).toBeNull()
  })
})

describe('storedLocaleFor', () => {
  it('returns the preference to the client who chose it', () => {
    expect(storedLocaleFor({ id: ME, locale: 'en' }, ME)).toBe('en')
  })

  /**
   * The rule this whole module exists for. Two Telegram accounts on one phone
   * share a cookie jar; the second must not inherit the first one's language.
   */
  it('withholds it from anyone else', () => {
    expect(storedLocaleFor({ id: ME, locale: 'en' }, 'client-bbb')).toBeNull()
  })

  it('withholds it before anyone has signed in', () => {
    expect(storedLocaleFor({ id: ME, locale: 'en' }, null)).toBeNull()
    expect(storedLocaleFor({ id: ME, locale: 'en' }, undefined)).toBeNull()
  })
})

describe('resolveLocale', () => {
  it('prefers what this client chose over what the server holds', () => {
    expect(resolveLocale({ id: ME, locale: 'en' }, ME, 'ru')).toBe('en')
  })

  it('falls back to the server when nothing was chosen', () => {
    expect(resolveLocale(null, ME, 'uz')).toBe('uz')
  })

  /** A preference belonging to someone else must not shadow the server's. */
  it('falls back to the server when the preference is another client’s', () => {
    expect(resolveLocale({ id: ME, locale: 'en' }, 'client-bbb', 'ru')).toBe('ru')
  })

  /**
   * Null leaves the locale alone, and the locale plugin has already set it from
   * Telegram — so a client with no stored preference and no server language
   * keeps their Telegram language instead of being forced to the default.
   */
  it('answers null when neither source says anything usable', () => {
    expect(resolveLocale(null, ME, null)).toBeNull()
    expect(resolveLocale(null, ME, 'de')).toBeNull()
    expect(resolveLocale(null, null, null)).toBeNull()
  })
})

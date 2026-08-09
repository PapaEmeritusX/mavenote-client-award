import { describe, it, expect } from 'vitest'
import { CLIENT_ERROR_CODES } from '~/types/api/errorCodes'
import { normalizeLocale } from '~/composables/useAppLocale'
import ru from '../../i18n/locales/ru.json'
import uz from '../../i18n/locales/uz.json'
import en from '../../i18n/locales/en.json'

const LOCALES = { ru, uz, en } as unknown as Record<string, Record<string, Record<string, string>>>

function flatten(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null) return [prefix]
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    flatten(v, prefix ? `${prefix}.${k}` : k),
  )
}

describe('locale files', () => {
  it.each(Object.keys(LOCALES))('%s has a message for every error code', (name) => {
    const errors = LOCALES[name]!.errors!
    for (const code of CLIENT_ERROR_CODES) {
      expect(errors[code], `${name} is missing errors.${code}`).toBeTruthy()
    }
  })

  it.each(Object.keys(LOCALES))('%s has a generic unknown-error message', (name) => {
    expect(LOCALES[name]!.errors!.unknown).toBeTruthy()
  })

  it('all locales define exactly the same key set', () => {
    const ruKeys = flatten(ru).sort()
    expect(flatten(uz).sort()).toEqual(ruKeys)
    expect(flatten(en).sort()).toEqual(ruKeys)
  })

  /**
   * Key parity alone cannot see this. A message that says "{when}" in ru and
   * forgets it in uz has the same key in both files, so the test above stays
   * green while the Uzbek string silently loses the date — and vue-i18n
   * renders no warning, it just interpolates nothing.
   */
  it('every message uses the same placeholders in all three locales', () => {
    const placeholders = (locale: unknown, key: string): string[] => {
      const value = key
        .split('.')
        .reduce<unknown>((acc, part) => (acc as Record<string, unknown>)?.[part], locale)
      return typeof value === 'string' ? [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort() : []
    }

    for (const key of flatten(ru)) {
      const expected = placeholders(ru, key)
      expect(placeholders(uz, key), `uz ${key} placeholders`).toEqual(expected)
      expect(placeholders(en, key), `en ${key} placeholders`).toEqual(expected)
    }
  })
})

describe('normalizeLocale', () => {
  it('accepts a supported primary subtag', () => {
    expect(normalizeLocale('ru')).toBe('ru')
    expect(normalizeLocale('uz')).toBe('uz')
    expect(normalizeLocale('en')).toBe('en')
  })

  it('strips region and script subtags', () => {
    expect(normalizeLocale('ru-RU')).toBe('ru')
    expect(normalizeLocale('uz-Latn-UZ')).toBe('uz')
    expect(normalizeLocale('en_US')).toBe('en')
  })

  it('returns null for an unsupported or missing language', () => {
    expect(normalizeLocale('de')).toBeNull()
    expect(normalizeLocale('')).toBeNull()
    expect(normalizeLocale(null)).toBeNull()
    expect(normalizeLocale(undefined)).toBeNull()
  })
})

import { getWebApp } from '~/composables/telegram/useTelegram'

export const SUPPORTED_LOCALES = ['ru', 'uz', 'en'] as const
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number]

export const DEFAULT_LOCALE: SupportedLocale = 'ru'

/**
 * Telegram sends BCP-47 tags like "ru-RU" or "uz-Latn-UZ"; we only support the
 * primary subtag. Anything unrecognized falls back rather than 404-ing a
 * message file.
 */
export function normalizeLocale(value: string | null | undefined): SupportedLocale | null {
  if (!value) return null
  const primary = value.toLowerCase().split(/[-_]/)[0]
  return (SUPPORTED_LOCALES as readonly string[]).includes(primary ?? '')
    ? (primary as SupportedLocale)
    : null
}

export function telegramLocale(): SupportedLocale | null {
  return normalizeLocale(getWebApp()?.initDataUnsafe?.user?.language_code)
}

export function useAppLocale() {
  const { locale, setLocale } = useI18n()

  /** Apply a backend-supplied language. No-ops when it is absent or unknown. */
  const applyLocale = async (value: string | null | undefined) => {
    const next = normalizeLocale(value)
    if (next && next !== locale.value) await setLocale(next)
  }

  /** Best guess before the backend has told us anything. */
  const applyTelegramLocale = async () => {
    const next = telegramLocale() ?? DEFAULT_LOCALE
    if (next !== locale.value) await setLocale(next)
  }

  return { locale, applyLocale, applyTelegramLocale }
}

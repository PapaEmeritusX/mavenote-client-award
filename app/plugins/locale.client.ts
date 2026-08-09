import { telegramLocale, DEFAULT_LOCALE } from '~/composables/useAppLocale'

/**
 * Seeds the locale from Telegram before the first paint, so the splash is not
 * briefly Russian for an English user. The backend's stored preference wins
 * later, once the splash has loaded the client (pages/index.vue).
 */
export default defineNuxtPlugin(async (nuxtApp) => {
  const i18n = (nuxtApp as unknown as {
    $i18n?: { locale: { value: string }; setLocale(l: string): Promise<void> }
  }).$i18n
  if (!i18n) return

  const next = telegramLocale() ?? DEFAULT_LOCALE
  if (next !== i18n.locale.value) await i18n.setLocale(next)
})

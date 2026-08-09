<script setup lang="ts">
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '~/components/ui/sheet'
import { SUPPORTED_LOCALES, useAppLocale, type SupportedLocale } from '~/composables/useAppLocale'
import { useClientStore } from '~/stores/client'
import type { StoredLocale } from '~/lib/localePreference'

/**
 * Settings, opened from Telegram's own ⋮ menu. Language is the only thing here
 * — everything else about a client lives on their account and is edited where
 * it is used.
 */
const open = defineModel<boolean>({ required: true })

const { locale } = useI18n()
const { setLocale } = useI18n()
const client = useClientStore()

/**
 * Endonyms, not translations: someone looking for their own language scans for
 * the word as they write it, not for whatever the current interface calls it.
 * Hardcoded rather than localized for the same reason — these must read the
 * same whichever language the app is currently in.
 */
const NAMES: Record<SupportedLocale, string> = {
  ru: 'Русский',
  uz: 'Oʻzbekcha',
  en: 'English',
}

const preference = useCookie<StoredLocale | null>('client_locale', {
  default: () => null,
  sameSite: 'lax',
  secure: !import.meta.dev,
  maxAge: 60 * 60 * 24 * 365,
})

async function choose(next: SupportedLocale) {
  if (next !== locale.value) await setLocale(next)

  // Stored against the client who chose it — see lib/localePreference.ts for
  // why the id travels with it.
  const id = client.me?.clientGlobalId
  if (id) preference.value = { id, locale: next }

  open.value = false
}
</script>

<template>
  <Sheet v-model:open="open">
    <!--
      Above everything else, deliberately.

      This is the one overlay in the app that is not opened from the page under
      it: it comes from Telegram's own ⋮ menu, which stays available while the
      appointment dialogs, the shop drawer, the reschedule sheet and the keypad
      are open. Every one of those is `z-50` (the keypad `z-60`), so at the
      shared default the language list opened *behind* whatever was already up
      — or in front of it, depending on nothing more than which portal mounted
      last, which is not a thing to leave to chance.

      Both halves are raised. The overlay is a sibling of the content inside the
      portal, so raising only the sheet would leave its scrim tied with the
      drawer it is supposed to dim.
    -->
    <SheetContent side="bottom" class="z-[70] border-border bg-surface" overlay-class="z-[70]">
      <SheetHeader class="px-1 text-left">
        <SheetTitle class="text-base font-medium text-fg">{{ $t('settings.language') }}</SheetTitle>
      </SheetHeader>

      <ul class="mt-2 divide-y divide-border">
        <li v-for="code in SUPPORTED_LOCALES" :key="code">
          <button
            type="button"
            class="flex w-full items-center gap-3 px-1 py-3 text-left"
            :aria-pressed="locale === code"
            @click="choose(code)"
          >
            <span class="min-w-0 flex-1 text-base text-fg">{{ NAMES[code] }}</span>
            <svg
              v-if="locale === code"
              class="h-4 w-4 shrink-0 text-fg"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fill-rule="evenodd"
                d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0l-3.5-3.5a1 1 0 1 1 1.4-1.4l2.8 2.8 6.8-6.8a1 1 0 0 1 1.4 0Z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
        </li>
      </ul>
    </SheetContent>
  </Sheet>
</template>

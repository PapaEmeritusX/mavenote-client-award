<script setup lang="ts">
import type { Component } from 'vue'
import { Globe, Instagram, MapPin, Phone, Send } from 'lucide-vue-next'
import { getWebApp } from '~/composables/telegram/useTelegram'
import { useHapticFeedback } from '~/composables/telegram/useHapticFeedback'
import { formatPhoneForDisplay } from '~/composables/usePhoneFormat'
import { shopContactTags, type ShopContactKind, type ShopContactTag } from '~/lib/shopContacts'
import type { ShopCard } from '~/types/api/client'

/**
 * The salon's own ways of being reached, as a row of chips under its
 * description: where it is, its number, its Telegram and Instagram, its site.
 *
 * Everything here is optional at the source — a shop card can carry all five or
 * none — so the row renders nothing at all rather than an empty strip, and the
 * page above it is written to not reserve space for it.
 */
const props = defineProps<{ shop: ShopCard }>()

const { t, locale } = useI18n()
const haptic = useHapticFeedback()

const tags = computed(() => shopContactTags(props.shop, locale.value))

/**
 * The map opens under the chips, in whatever surface they are in — the shop
 * page or the appointments list's drawer — rather than as an overlay over it.
 * A second tap closes it again.
 *
 * `mapMounted` latches on first open and never clears: `v-if` on it plus the
 * `Lazy` prefix keeps the map wrapper's chunk off the critical path for the
 * majority who never tap the chip, and once paid for there is no reason to
 * throw it away.
 */
const mapOpen = ref(false)
const mapMounted = ref(false)

/**
 * The number is not on the chip until it is asked for.
 *
 * A phone number printed in the middle of a row of chips is the longest thing
 * there, so it dominates a header that is meant to be scanned, and it is
 * detail nobody needs while they are still deciding whether to book. First tap
 * reveals it, second tap dials — which also means the dialer can never open
 * from a mis-tap while scrolling.
 */
const phoneRevealed = ref(false)

// A different salon is a different number; leaving it revealed would show the
// previous shop's digits for a frame.
watch(() => props.shop.shopExternalId, () => (phoneRevealed.value = false))

/**
 * Which chips are a disclosure rather than a link, and whether they are open.
 * Absent for the three that simply leave, so `aria-expanded` is omitted on them
 * rather than announced as "collapsed" on a link that never expands.
 */
const EXPANDS = computed<Partial<Record<ShopContactKind, boolean>>>(() => ({
  location: mapOpen.value,
  phone: phoneRevealed.value,
}))

const ICONS: Record<ShopContactKind, Component> = {
  location: MapPin,
  phone: Phone,
  telegram: Send,
  instagram: Instagram,
  website: Globe,
}

/**
 * A chip shows the salon's own words where it has any — a handle, a city, a
 * hostname — and a translated one only where it does not.
 */
function labelFor(tag: ShopContactTag): string {
  if (tag.kind === 'phone') {
    // Stored as bare digits ("998946942999"); spaced out before it is shown.
    return phoneRevealed.value ? formatPhoneForDisplay(props.shop.phoneNumber) : t('booking.phone')
  }
  return tag.label ?? t('booking.onMap')
}

/**
 * Four different destinations, because they are four different things.
 *
 * The map opens a sheet over this page — the client is glancing at where the
 * salon is, not leaving to navigate there, and the sheet's own button handles
 * the leaving.
 *
 * `tel:` goes straight to `window.open`: `openLink` accepts http(s) only and
 * raises `WebAppTgUrlInvalid` on anything else, so routing the number through it
 * would fail silently on exactly the clients where it matters most. A plain
 * `<a href="tel:">` is not an option either — it does nothing inside the iOS
 * WebView.
 *
 * `t.me` goes through `openTelegramLink`, which opens the chat; `openLink`
 * would open the web preview of the profile instead.
 *
 * Everything else goes through `openLink`, whose whole purpose is to leave
 * without navigating the Mini App away. `window.open` is only the fallback for
 * a client too old to have it — never `location.href`, which would tear down
 * the SPA and everything the client has selected on this page.
 */
function activate(tag: ShopContactTag) {
  haptic.impact('light')
  const webApp = getWebApp()

  if (tag.kind === 'location') {
    mapMounted.value = true
    mapOpen.value = !mapOpen.value
    return
  }
  if (tag.kind === 'phone') {
    if (!phoneRevealed.value) {
      phoneRevealed.value = true
      return
    }
    window.open(tag.url, '_blank')
    return
  }
  if (tag.kind === 'telegram' && webApp?.openTelegramLink) {
    webApp.openTelegramLink(tag.url)
    return
  }
  if (webApp?.openLink) {
    webApp.openLink(tag.url)
    return
  }
  window.open(tag.url, '_blank')
}
</script>

<template>
  <!--
    Wrapping, deliberately, rather than a horizontal scroller. A row that scrolls
    sideways sits directly above a page that scrolls vertically and steals the
    gesture; wrapping to a second line costs a few pixels and takes nothing away.
  -->
  <div v-if="tags.length">
    <div class="flex flex-wrap gap-2">
      <button
        v-for="tag in tags"
        :key="tag.kind"
        type="button"
        :aria-expanded="EXPANDS[tag.kind]"
        class="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1
               text-sm transition-colors active:bg-surface-raised
               [@media(hover:hover)and(pointer:fine)]:hover:text-fg"
        :class="
          EXPANDS[tag.kind] ? 'border-fg-subtle text-fg' : 'border-border text-fg-muted'
        "
        @click="activate(tag)"
      >
        <component :is="ICONS[tag.kind]" class="size-3.5 shrink-0" />
        <span class="truncate">{{ labelFor(tag) }}</span>
      </button>
    </div>

    <!--
      Under the chips, in the same surface. `v-show` rather than `v-if` so that
      closing and reopening does not rebuild the map — Yandex re-fetches tiles
      for every fresh instance, and a client toggling it twice should not pay
      for that twice.
    -->
    <LazyShopMapPanel
      v-if="mapMounted"
      v-show="mapOpen"
      :shop="shop"
      :expanded="mapOpen"
      class="mt-3"
    />
  </div>
</template>

<script setup lang="ts">
import {
  YandexMap,
  YandexMapDefaultFeaturesLayer,
  YandexMapDefaultMarker,
  YandexMapDefaultSchemeLayer,
} from 'vue-yandex-maps'
import { ArrowUpRight } from 'lucide-vue-next'
import { getWebApp } from '~/composables/telegram/useTelegram'
import { shopLngLat, twoGisUrl, yandexMapsUrl } from '~/lib/shopContacts'
import type { ShopCard } from '~/types/api/client'

/**
 * Where the salon is, drawn in place under the contact chips.
 *
 * This started as a link out to yandex.uz, which threw the client out of the
 * Mini App to answer a question they were only glancing at, and then as a sheet
 * over the page, which was better but still an overlay — and stacked as a second
 * dialog when the chips were themselves inside the appointments list's drawer.
 * Inline is the version with no such problem: the map opens where it was asked
 * for, the surface underneath keeps its own scroll, and nothing has to reason
 * about which overlay is on top.
 */
const props = defineProps<{ shop: ShopCard; expanded: boolean }>()

const { t, locale } = useI18n()
const config = useRuntimeConfig()

/** Yandex's LngLat: longitude first. See `shopLngLat`. */
const center = computed(() => shopLngLat(props.shop.location))

/**
 * Both maps, because which one someone has is not ours to assume: Yandex and
 * 2GIS are each the default for a large share of this market, and the one you
 * do not use is the one that opens a browser page you then have to re-search in.
 */
const linkOuts = computed(() =>
  [
    {
      key: 'yandex',
      label: t('booking.mapYandex'),
      url: yandexMapsUrl(props.shop.location, locale.value),
    },
    { key: '2gis', label: t('booking.map2gis'), url: twoGisUrl(props.shop.location) },
  ].filter((link): link is { key: string; label: string; url: string } => link.url !== null),
)

/**
 * No key, no map — but still an address and still a way to get there.
 *
 * The key arrives from the container environment at runtime, so "misconfigured
 * deploy" is a state this component can actually be in, and it is not worth an
 * error screen: everything except the tiles still works.
 */
const hasApiKey = computed(() =>
  Boolean((config.public.yandexMaps as { apikey?: string } | undefined)?.apikey),
)

/**
 * The marker is drawn onto the map's own canvas by Yandex, so it takes a colour
 * value rather than a class and cannot use a token the way the rest of the app
 * does. Reading the token off the document keeps `main.css` the one place the
 * palette is defined instead of forking a second copy of it here.
 *
 * Yandex wants a colour per theme; this app has one theme, so both are the same
 * value and the pin looks the same as everything else on the page.
 */
const markerColor = ref({ day: '#fafafa', night: '#fafafa' })
onMounted(() => {
  const fg = getComputedStyle(document.documentElement).getPropertyValue('--color-fg').trim()
  if (fg) markerColor.value = { day: fg, night: fg }
})

function openExternally(url: string) {
  const webApp = getWebApp()
  if (webApp?.openLink) {
    webApp.openLink(url)
    return
  }
  window.open(url, '_blank')
}
</script>

<template>
  <div>
    <!--
      `v-if="expanded"` on the map itself rather than on this whole block: the
      Yandex script loads on first render and the canvas measures itself against
      a container that has to already have a height, so it cannot be built inside
      something collapsed to zero.
    -->
    <!--
      `data-vaul-no-drag`: every pixel of a map is a drag target, in every
      direction, and both surfaces this panel appears on read a drag as
      something else. Inside the appointments drawer, vaul takes a downward drag
      as drag-to-dismiss and slides the drawer away under the finger; on the shop
      page, `usePullToRefresh` takes the same drag as a pull. Neither could see
      the map on its own — the drawer sees a child of its content, and the pull
      only looks for nested *scrollers*, which a map (`overflow: hidden`) is not.

      One attribute answers both: vaul reads it natively, and usePullToRefresh
      was taught the same selector rather than inventing a second one.
    -->
    <div
      v-if="center && hasApiKey"
      data-vaul-no-drag
      class="h-64 overflow-hidden rounded-xl border border-border"
    >
      <YandexMap
        v-if="expanded"
        :settings="{ location: { center, zoom: 16 } }"
        width="100%"
        height="100%"
      >
        <!--
          The whole reason this is worth a dependency: Yandex's own dark scheme,
          so the map is not a white rectangle punched into a pitch black app.
        -->
        <YandexMapDefaultSchemeLayer :settings="{ theme: 'dark' }" />
        <YandexMapDefaultFeaturesLayer />
        <YandexMapDefaultMarker
          :settings="{ coordinates: center, color: markerColor, title: shop.shopName }"
        />
      </YandexMap>
    </div>

    <p v-if="shop.location?.streetAddress" class="mt-2 text-sm leading-relaxed text-fg-muted">
      {{ shop.location.streetAddress }}
    </p>

    <!--
      The links out, below the map rather than instead of it. Someone who has
      looked and decided to go wants their own maps app: it has their location,
      the traffic and the route, and none of that is this app's job.
    -->
    <div v-if="linkOuts.length" class="mt-2 flex gap-2">
      <button
        v-for="link in linkOuts"
        :key="link.key"
        type="button"
        class="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border
               px-3 py-2.5 text-sm text-fg transition-colors active:bg-surface-raised
               [@media(hover:hover)and(pointer:fine)]:hover:bg-surface-raised"
        @click="openExternally(link.url)"
      >
        <span class="truncate">{{ link.label }}</span>
        <ArrowUpRight class="size-4 shrink-0" />
      </button>
    </div>
  </div>
</template>

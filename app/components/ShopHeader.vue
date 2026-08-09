<script setup lang="ts">
import { formatShopCode } from '~/lib/shopCode'
import type { ShopCard } from '~/types/api/client'

/**
 * Who the salon is: its name, what it does, its own blurb, the ways to reach it
 * and the code it prints.
 *
 * Extracted from the shop page because the appointments list shows the same
 * thing in a drawer, and two copies of this markup would drift — the tags were
 * added here and would simply have been missing there.
 *
 * `as` exists because the same block is a page's `<header>` in one place and a
 * plain `<div>` inside a drawer that already has its own heading in the other;
 * nesting a second `<header>` there would be wrong.
 */
withDefaults(defineProps<{ shop: ShopCard; as?: string; titleClass?: string }>(), {
  as: 'header',
  titleClass: 'text-xl font-medium text-fg',
})

/**
 * What lets this block travel between the drawer and the page.
 *
 * A view transition matches old and new snapshots by name, and animates the
 * matched pair from where it was to where it lands. Both places this component
 * renders are the two ends of exactly that journey — the appointments drawer and
 * the shop page — and they are never on screen at once, which is the condition
 * for a name being legal.
 *
 * Set here rather than at the call sites so the two can never drift apart and
 * quietly stop matching.
 */
const VIEW_TRANSITION_NAME = 'shop-header'
</script>

<template>
  <component :is="as" :style="{ viewTransitionName: VIEW_TRANSITION_NAME }">
    <h1 :class="titleClass">{{ shop.shopName }}</h1>
    <p v-if="shop.categoryName" class="mt-0.5 text-sm text-fg-muted">
      {{ shop.categoryName }}
    </p>

    <!--
      The salon's own words, under the name (API doc §7). Not run through i18n
      and not translated — it is whatever language the master wrote in. Clamped
      because the field has no length cap server-side.
    -->
    <ClampedText v-if="shop.description" :text="shop.description" class="mt-2" />

    <!--
      Under the salon's own words, above the code: the description says what this
      place is, the chips say how to reach it, and the code is record-keeping.
      Renders nothing when the shop filled none of the fields in, so the `mt-3`
      lives on the component rather than on a wrapper that would otherwise leave
      a gap.
    -->
    <ShopContactTags :shop="shop" class="mt-3" />

    <p class="mt-2 text-xs text-fg-subtle">
      {{ $t('booking.code') }}
      <span class="font-mono tracking-wider">{{ formatShopCode(shop.publicCode) }}</span>
    </p>
  </component>
</template>

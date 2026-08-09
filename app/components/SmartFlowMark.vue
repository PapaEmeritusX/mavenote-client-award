<script setup lang="ts">
/**
 * The Smart Flow mark.
 *
 * Drawn rather than borrowed from the icon set on purpose: Smart Flow is a named
 * feature, and a stock clock or sparkle would make it look like a generic
 * "recommended" badge — which is exactly the reading that made an earlier dot
 * beside these times feel like "busy" instead of "helpful".
 *
 * What it says: three blocks packed flush, a day with no gaps left in it, and
 * the spark above the middle one for the booking that closed the gap. Filled
 * shapes only, no strokes, so it stays legible at 14px where a 1px outline
 * would break up.
 *
 * `currentColor` throughout, so it takes the tone of whatever it sits beside —
 * bright against the page, inverted inside a selected control.
 */
withDefaults(defineProps<{ size?: number }>(), { size: 16 })
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <!-- The neighbouring bookings, dimmed: they were already there. -->
    <rect x="2.5" y="10" width="5.5" height="11" rx="2" fill="currentColor" opacity="0.35" />
    <!-- The slot Smart Flow is offering, sitting flush between them. -->
    <rect x="9.25" y="10" width="5.5" height="11" rx="2" fill="currentColor" />
    <rect x="16" y="10" width="5.5" height="11" rx="2" fill="currentColor" opacity="0.35" />
    <!--
      The spark, over the slot that closes the gap. Sized to clear the bars by a
      visible margin: an earlier version reached to within half a pixel of them
      and the whole mark fused into one blob at 16px, reading as a candle rather
      than as three blocks and a spark.
    -->
    <path
      d="M12 2l1.15 2.05L15.2 5.2l-2.05 1.15L12 8.4l-1.15-2.05L8.8 5.2l2.05-1.15z"
      fill="currentColor"
    />
  </svg>
</template>

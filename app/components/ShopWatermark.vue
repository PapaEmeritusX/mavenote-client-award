<script setup lang="ts">
/**
 * The salon's own name, repeated on the diagonal behind the drawer's contents —
 * the app's one piece of decoration, and the only one that is different for
 * every salon.
 *
 * Deliberately barely there. This sits behind a description, contact chips and
 * sometimes a map, and text behind text is the reliable way to make body copy
 * unreadable on a phone at low brightness; at this opacity it registers as
 * paper, not as words. If it is legible enough to read, it is too strong.
 *
 * Laid out as rotated rows of real text rather than an SVG `<pattern>`, which
 * would need the tile sized to the rendered text — a measurement that has to be
 * redone per name, per script and per font load. CSS already knows how wide a
 * string is.
 */
const props = defineProps<{ text: string }>()

/**
 * Past this a name stops tiling and starts smearing: the rows no longer read as
 * a repeated word, just as noise. Nothing is shown rather than something wrong.
 */
const MAX_NAME_LENGTH = 28

/** Enough rows to cover the drawer once the block is turned 45°. */
const ROWS = 12

/** Roughly a drawer's diagonal in characters, at this size and tracking. */
const TARGET_ROW_LENGTH = 40

const name = computed(() => props.text.trim().toUpperCase())

const show = computed(() => name.value.length > 0 && name.value.length <= MAX_NAME_LENGTH)

/**
 * One row, repeated enough times to run past both edges. The separator gives
 * the row a rhythm; without it a short name reads as one long nonsense string.
 */
const row = computed(() => {
  const unit = `${name.value} · `
  return unit.repeat(Math.max(2, Math.ceil(TARGET_ROW_LENGTH / unit.length)))
})
</script>

<template>
  <div
    v-if="show"
    class="pointer-events-none absolute inset-0 select-none overflow-hidden"
    aria-hidden="true"
  >
    <!--
      Twice the drawer's width so the corners are still covered once the block is
      rotated, and opacity applied once here rather than per row — stacked
      translucent rows would darken where they overlap.
    -->
    <div
      class="absolute left-1/2 top-1/2 flex w-[200%] -translate-x-1/2 -translate-y-1/2
             -rotate-45 flex-col gap-5 opacity-[0.05]"
    >
      <!--
        Alternate rows are nudged sideways so the repeats do not line up into
        vertical columns, which is what makes tiled text look tiled.
      -->
      <p
        v-for="index in ROWS"
        :key="index"
        class="whitespace-nowrap text-center text-xl font-semibold uppercase tracking-[0.35em] text-fg"
        :style="{ transform: `translateX(${index % 2 ? '-2.5rem' : '2.5rem'})` }"
      >{{ row }}</p>
    </div>
  </div>
</template>

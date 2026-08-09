<script setup lang="ts">
import { useElementSize } from '@vueuse/core'

/**
 * A dotted outline that follows a rounded rectangle. Drop it inside a
 * `relative` element; it fills the box and draws on top of nothing.
 *
 * Not `border-style: dotted`, which paints whatever shape the engine picks — a
 * square on WebKit at most widths — with no way in CSS to ask for another. And
 * not a repeating mask either: four edge tiles cannot turn a corner, so a masked
 * border can only ever be a square one.
 *
 * A zero-length dash with a round cap can. `stroke-dasharray="0 gap"` puts
 * nothing between the caps, so every dash renders as its cap alone — a circle,
 * the width of the stroke — and the browser walks those caps along whatever path
 * it is given, around the corner radius included, at even spacing.
 *
 * It measures **itself** rather than a parent: `absolute inset-0` makes its own
 * size the element's padding box, so there is no ref to thread through and no
 * assumption about who the parent is. The viewBox is then in real pixels, which
 * keeps the dots round — an SVG stretched to fit would oval them.
 *
 * `currentColor`, so the dots are whatever the text is and the caller keeps
 * using the palette tokens.
 */
const props = withDefaults(
  defineProps<{
    /** Dot diameter, in pixels. This is the stroke width. */
    size?: number
    /**
     * Preferred centre-to-centre spacing. Treated as a target, not a promise —
     * see `gap` below, which rounds it to whatever divides the perimeter evenly.
     */
    gap?: number
    /** Corner radius, clamped to half the shorter side. */
    radius?: number
  }>(),
  { size: 3, gap: 9, radius: 14 },
)

const root = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(root)

/** Inset by half the stroke, or the dots straddle the edge and get clipped. */
const inset = computed(() => props.size / 2)

const boxWidth = computed(() => width.value - props.size)
const boxHeight = computed(() => height.value - props.size)

const radius = computed(() =>
  Math.max(0, Math.min(props.radius, boxWidth.value / 2, boxHeight.value / 2)),
)

const ready = computed(() => boxWidth.value > 0 && boxHeight.value > 0)

/**
 * The rounded rect's own perimeter: the four straight runs left after the
 * corners are cut, plus the four quarter-circles that replace them — which
 * together are one whole circle of that radius.
 */
const perimeter = computed(() => {
  const straight = 2 * (boxWidth.value - 2 * radius.value) + 2 * (boxHeight.value - 2 * radius.value)
  return straight + 2 * Math.PI * radius.value
})

/**
 * The spacing actually used, and the reason this component does arithmetic at
 * all rather than passing `gap` straight through.
 *
 * A dash pattern starts at the path's start point and repeats until the path
 * runs out. The perimeter is almost never a whole multiple of the spacing, so
 * the pattern is mid-period when it reaches the seam and the last dot lands too
 * close to the first — one visibly tight pair on an otherwise even run, which is
 * exactly the kind of flaw the eye finds immediately.
 *
 * Rounding to a whole number of dots and dividing the perimeter back out puts
 * the pattern's end exactly on its start. The spacing shifts by at most half a
 * dot from what was asked for, which nobody can see; the bunching, which
 * everybody can, is gone.
 */
const gap = computed(() => {
  const count = Math.max(4, Math.round(perimeter.value / props.gap))
  return perimeter.value / count
})
</script>

<template>
  <span ref="root" class="pointer-events-none absolute inset-0" aria-hidden="true">
    <svg v-if="ready" class="h-full w-full" :viewBox="`0 0 ${width} ${height}`" fill="none">
      <rect
        :x="inset"
        :y="inset"
        :width="boxWidth"
        :height="boxHeight"
        :rx="radius"
        stroke="currentColor"
        :stroke-width="size"
        stroke-linecap="round"
        :stroke-dasharray="`0 ${gap.toFixed(3)}`"
      />
    </svg>
  </span>
</template>

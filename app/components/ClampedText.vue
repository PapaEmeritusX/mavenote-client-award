<script setup lang="ts">
/**
 * Free text of unknown length, clamped to a few lines with a way to open it.
 *
 * The salon's description has no cap server-side — it is a `text` column the
 * master types into — so it can be a six-word tagline or six paragraphs, and
 * the header has to survive both. Clamped, the page below it stays where the
 * client expects; expanded, nothing is hidden from them.
 *
 * Whether the toggle appears is *measured*, not guessed from a character count.
 * A length heuristic cannot work here: the same 120 characters are two lines of
 * Russian and four of Uzbek, and either way it would show a "more" button that
 * reveals nothing, or hide text with no way to reach it.
 */
const props = withDefaults(
  defineProps<{
    text: string
    /** Lines shown while clamped. Tailwind needs these spelled out, see below. */
    lines?: 2 | 3 | 4
  }>(),
  { lines: 3 },
)

const { t } = useI18n()

const expanded = ref(false)
const body = ref<HTMLElement | null>(null)
const overflows = ref(false)

/**
 * Written out rather than interpolated into `line-clamp-${n}`: Tailwind scans
 * source for complete class names, and a template literal produces none — the
 * utility would simply not be generated.
 */
const clampClass = computed(
  () => ({ 2: 'line-clamp-2', 3: 'line-clamp-3', 4: 'line-clamp-4' })[props.lines],
)

function measure() {
  const el = body.value
  if (!el) return
  // Only meaningful while clamped; expanded, the two heights are equal by
  // definition and would answer "no overflow" for text that plainly overflowed.
  if (expanded.value) return
  overflows.value = el.scrollHeight > el.clientHeight + 1
}

onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
})

onUnmounted(() => window.removeEventListener('resize', measure))

// A locale switch re-renders the text at a different width and wrap.
watch(() => props.text, () => nextTick(measure))
</script>

<template>
  <div>
    <!--
      `whitespace-pre-line` keeps the master's own line breaks — a list of
      services typed one per line reads as one run-on sentence without it —
      while still collapsing the runs of spaces that come with hand-typed text.
    -->
    <!--
      Set as body copy — `text-base` in `--color-fg`, with relaxed leading for a
      paragraph — rather than as another caption. At `text-sm` in `--color-fg-muted`
      it rendered identically to the category label directly above it, and the
      salon's own words disappeared into a run of grey metadata. Hierarchy is
      still intact: the name above is larger and heavier.
    -->
    <p
      ref="body"
      class="whitespace-pre-line break-words text-base leading-relaxed text-fg"
      :class="expanded ? '' : clampClass"
    >{{ text }}</p>

    <button
      v-if="overflows"
      type="button"
      class="mt-1 text-sm text-fg-muted transition-colors [@media(hover:hover)and(pointer:fine)]:hover:text-fg"
      @click="expanded = !expanded"
    >
      {{ expanded ? t('common.less') : t('common.more') }}
    </button>
  </div>
</template>

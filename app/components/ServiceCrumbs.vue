<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { ServiceGroup } from '~/lib/serviceTree'

/**
 * The trail into a nested category, as a horizontally scrollable row of crumbs.
 *
 * Ported in spirit from the merchant app's service settings, which solves the
 * same problem: the tree goes up to four deep, category names are written by the
 * shop and can be long, and stacking them vertically or wrapping them costs more
 * of a phone screen than the list they are labelling. Four levels plus the root
 * is five crumbs, which is past what fits on a phone in one line — hence the
 * scroll rather than a layout that hopes they are short.
 *
 * Scrolls rather than truncates. An ellipsised middle crumb is unreadable and
 * still untappable, and the way back is the whole reason this exists.
 */
const props = defineProps<{
  /** Root first. Empty means the top level, where this renders nothing. */
  path: ServiceGroup[]
  /** Label for the root crumb — the caller owns the wording. */
  rootLabel: string
  /** Label for the synthetic catch-all, which has no name of its own. */
  unfiledLabel: string
}>()

/** `0` is the root; `n` keeps the first n crumbs. */
const emit = defineEmits<{ (e: 'navigate', depth: number): void }>()

const scroller = ref<HTMLElement | null>(null)

const label = (group: ServiceGroup) => group.name ?? props.unfiledLabel

/**
 * Keep the deepest crumb in view.
 *
 * Descending appends to the right, off the end of a full row — the one crumb
 * that says where you now are would be the one you cannot see. Jumps rather
 * than animates: this fires as a direct result of a tap, and a scroll that
 * glides after a navigation reads as the page still settling.
 */
watch(
  () => props.path.length,
  async () => {
    await nextTick()
    const el = scroller.value
    if (el) el.scrollLeft = el.scrollWidth
  },
)
</script>

<template>
  <!--
    No negative margin to bleed into the page gutter, however much better the
    scroll would look for it: this sits inside `<main>`, whose overflow is the
    layout's, and anything wider than that box makes the whole page draggable
    sideways. That bug has been fixed here once already.
  -->
  <div
    v-if="path.length > 0"
    ref="scroller"
    class="mb-2 overflow-x-auto"
    :aria-label="rootLabel"
  >
    <!-- Tracks the tree's own category size; a trail smaller than what it leads
         back to reads as a caption rather than as navigation. -->
    <div class="flex w-max items-center gap-1 whitespace-nowrap text-base">
      <button
        type="button"
        class="rounded-lg px-2 py-1 text-fg-muted transition-colors active:bg-surface-raised
               [@media(hover:hover)and(pointer:fine)]:hover:bg-surface-raised"
        @click="emit('navigate', 0)"
      >
        {{ rootLabel }}
      </button>

      <template v-for="(group, index) in path" :key="group.id">
        <ChevronRight :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        <!-- Where you are: stated, not offered. Tapping it would do nothing. -->
        <span v-if="index === path.length - 1" class="px-2 py-1 font-medium text-fg">
          {{ label(group) }}
        </span>
        <button
          v-else
          type="button"
          class="rounded-lg px-2 py-1 text-fg-muted transition-colors active:bg-surface-raised
                 [@media(hover:hover)and(pointer:fine)]:hover:bg-surface-raised"
          @click="emit('navigate', index + 1)"
        >
          {{ label(group) }}
        </button>
      </template>
    </div>
  </div>
</template>

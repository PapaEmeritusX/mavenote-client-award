<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next'
import type { PullToRefresh } from '~/composables/usePullToRefresh'

/**
 * The spinner for `usePullToRefresh`.
 *
 * Takes the whole controller rather than five separate props — they are only
 * ever passed together, and splitting them would let a caller wire up four.
 *
 * **The parent must be `relative`.** This is absolutely positioned so it never
 * occupies layout space and the content does not jump when it appears. It is
 * only ever visible while its scroller is at the top, which is exactly where it
 * renders, so it needs no scroll tracking of its own.
 */
const props = defineProps<{ pull: PullToRefresh }>()

const { t } = useI18n()

/**
 * Parked 40px above the top edge at rest, so the pull draws it into view rather
 * than popping it in at full size.
 */
const RESTING_OFFSET_PX = 40
</script>

<template>
  <div
    v-show="props.pull.visible.value"
    class="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center"
    :class="props.pull.dragging.value ? '' : 'transition-transform duration-200'"
    :style="{ transform: `translateY(${props.pull.offset.value - RESTING_OFFSET_PX}px)` }"
    role="status"
    :aria-label="t('common.loading')"
  >
    <span
      class="flex size-9 items-center justify-center rounded-full border border-border
             bg-surface-raised text-fg shadow-lg"
    >
      <!-- Flipped once armed: the arrow turning over is the "let go" cue. -->
      <RefreshCw
        :size="16"
        :class="props.pull.refreshing.value ? 'animate-spin' : 'transition-transform'"
        :style="
          props.pull.refreshing.value
            ? undefined
            : { transform: `rotate(${props.pull.armed.value ? 180 : 0}deg)` }
        "
        aria-hidden="true"
      />
    </span>
  </div>
</template>

<script setup lang="ts">
import type { CheckboxRootEmits, CheckboxRootProps } from "reka-ui"
import type { HTMLAttributes } from "vue"
import { reactiveOmit } from "@vueuse/core"
import {
  CheckboxIndicator,
  CheckboxRoot,
  useForwardPropsEmits,
} from "reka-ui"
import { Check } from "lucide-vue-next"
import { cn } from "@/lib/utils"

/**
 * Vendored the same way as Switch.vue, but retuned to this app's palette
 * rather than shipped with shadcn's stock classes. Those reference
 * `border-primary`, which resolves to #fafafa here, so an *unchecked* box
 * would render with a bright white border against the black page while every
 * field next to it uses `border-border` (#262626).
 *
 * Consumers must compare the model against `true`, not truthiness:
 * reka-ui types it as `boolean | 'indeterminate' | null`, and 'indeterminate'
 * is truthy.
 */
const props = defineProps<CheckboxRootProps & { class?: HTMLAttributes["class"] }>()

const emits = defineEmits<CheckboxRootEmits>()

const delegatedProps = reactiveOmit(props, "class")

const forwarded = useForwardPropsEmits(delegatedProps, emits)
</script>

<template>
  <CheckboxRoot
    v-bind="forwarded"
    :class="cn(
      'peer size-5 shrink-0 rounded border border-border bg-surface-raised transition-colors',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg-subtle focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
      'disabled:cursor-not-allowed disabled:opacity-50',
      'data-[state=checked]:border-action data-[state=checked]:bg-action',
      props.class,
    )"
  >
    <CheckboxIndicator class="flex size-full items-center justify-center text-action-fg">
      <slot>
        <Check class="size-3.5" :stroke-width="3" />
      </slot>
    </CheckboxIndicator>
  </CheckboxRoot>
</template>

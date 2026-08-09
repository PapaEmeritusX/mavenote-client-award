<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { ServiceGroup } from '~/lib/serviceTree'
import { UNFILED_GROUP_ID, groupHoldsSelection } from '~/lib/serviceTree'

/**
 * One category, unfolding in place. Recursive — the tree is up to four deep and
 * ragged, so this calls itself rather than special-casing a second tier.
 *
 * Nothing is ever replaced or folded away by opening something else: any number
 * of branches stay open at once, and a category opened deep in one branch leaves
 * every other exactly as the client left it. The cost is a list that grows,
 * which is the trade taken deliberately — losing sight of the rest of the
 * catalog to see one branch of it is the worse half.
 *
 * Openness is not local state. It is read from `openIds`, which the selector
 * owns, so folding a subtree from anywhere — a crumb, a back gesture — needs no
 * message to the nodes inside it.
 */
const props = defineProps<{
  group: ServiceGroup
  /**
   * Ancestors down to and including this node. Threaded rather than derived,
   * because a node cannot see its parents — and the selector needs the chain to
   * label the breadcrumb when this one is opened.
   */
  trail: ServiceGroup[]
  /** Ids of every category currently unfolded, in any branch. */
  openIds: number[]
  selectedIds: number[]
  /** Which service's variant dropdown is open. Threaded through, not owned. */
  openServiceId: number | null
}>()

const emit = defineEmits<{
  (e: 'toggle', variantId: number): void
  (e: 'add', variantId: number): void
  (e: 'remove', variantId: number): void
  (e: 'open', serviceId: number | null): void
  (e: 'navigate', payload: { group: ServiceGroup; trail: ServiceGroup[] }): void
}>()

const { t } = useI18n()

const open = computed(() => props.openIds.includes(props.group.id))

/** Services filed nowhere still have to be reachable — API doc §7a. */
const label = computed(() => props.group.name ?? t('booking.otherCategory'))

/**
 * Something chosen is somewhere below. Recursive, so a selection four levels
 * down still marks the collapsed row that leads to it — otherwise the only way
 * to find it again is to open every branch.
 */
const holdsSelection = computed(() => groupHoldsSelection(props.group, props.selectedIds))
</script>

<template>
  <div>
    <button
      type="button"
      class="flex w-full items-center gap-2 py-2.5 text-left"
      :aria-expanded="open"
      @click="emit('navigate', { group, trail })"
    >
      <ChevronRight
        :size="16"
        class="shrink-0 text-fg-subtle transition-transform"
        :class="{ 'rotate-90': open }"
        aria-hidden="true"
      />

      <!--
        A step above body copy. A category is a heading for everything under it,
        and at `text-base` it sat at exactly the size of the service names it
        was supposed to be organising — the tree read as one flat list.
      -->
      <span
        class="min-w-0 flex-1 truncate text-lg"
        :class="group.id === UNFILED_GROUP_ID ? 'text-fg-muted' : 'text-fg'"
      >
        {{ label }}
      </span>

      <!-- A count, not a badge: it informs, it does not demand anything. -->
      <span class="shrink-0 text-base text-fg-subtle">{{ group.totalServices }}</span>
      <span
        v-if="holdsSelection"
        class="h-1.5 w-1.5 shrink-0 rounded-full bg-action"
        :aria-label="t('booking.hasSelection')"
      />
    </button>

    <!--
      One step of indent per level, not more. Four levels at a wider step eats
      most of a phone's width before the category name starts, and by then the
      disclosure arrows carry the hierarchy on their own.
    -->
    <div v-if="open" class="pl-4">
      <ServiceTreeNode
        v-for="child in group.children"
        :key="child.id"
        :group="child"
        :trail="[...trail, child]"
        :open-ids="openIds"
        :selected-ids="selectedIds"
        :open-service-id="openServiceId"
        @toggle="emit('toggle', $event)"
        @add="emit('add', $event)"
        @remove="emit('remove', $event)"
        @open="emit('open', $event)"
        @navigate="emit('navigate', $event)"
      />

      <ServiceRow
        v-for="service in group.services"
        :key="service.serviceId"
        :service="service"
        :selected-ids="selectedIds"
        :open-service-id="openServiceId"
        @toggle="emit('toggle', $event)"
        @add="emit('add', $event)"
        @remove="emit('remove', $event)"
        @open="emit('open', $event)"
      />
    </div>
  </div>
</template>

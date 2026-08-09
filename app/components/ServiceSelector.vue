<script setup lang="ts">
import type { ShopCategoryTree, ShopService } from '~/types/api/client'
import type { ServiceGroup } from '~/lib/serviceTree'
// The row's own chrome — chevron, unfiled label, selection dot — belongs to
// ServiceTreeNode now; this file only owns which chain is open.
import { buildServiceGroups, serviceCombinations, groupIdsUnder } from '~/lib/serviceTree'
import { registerSwipeBackHandler } from '~/lib/swipeNav'
import { formatPrice, splitDuration, NBSP } from '~/lib/booking'

/**
 * The service picker, in normal page flow.
 *
 * It used to be a bordered box holding everything. It is not one any more, on
 * purpose: with categories nesting up to four levels and variants opening
 * inside them, a container around the whole thing draws a frame around the
 * page's main content and then indents twice more inside it. The rows sit
 * directly on the page and separate with hairlines instead.
 *
 * Two views of the same catalog:
 *
 * - **By service** (default) — one row per service, its choices shown as the
 *   same dropdown control the merchant app uses. Variants are the generated
 *   combinations of a service's option sets, so a shop with two option sets of
 *   three options each produces nine of them for one service. Keeping them in a
 *   dropdown is what keeps the list readable; showing that dropdown up front is
 *   what stops a choice going unnoticed.
 * - **Every variant** — the whole product, flat. For the client who knows what
 *   they want and would rather scan than open four dropdowns.
 *
 * Presentational: selection lives in the booking store and the page wires it.
 */
const props = defineProps<{
  services: ShopService[]
  selectedIds: number[]
  /** §7a. Null while it loads, or when the shop filed nothing. */
  categoryTree?: ShopCategoryTree | null
  /**
   * Whether that null still has an answer coming. Without it the two meanings
   * of a null tree are indistinguishable and the ungrouped list renders for the
   * one frame before the grouped one replaces it — the whole catalog appearing
   * expanded and then folding itself away. Optional: a caller that does not
   * pass it keeps the old behaviour of falling back immediately.
   */
  categoriesLoading?: boolean
}>()

const emit = defineEmits<{
  (e: 'toggle', variantId: number): void
  (e: 'add', variantId: number): void
  (e: 'remove', variantId: number): void
  /**
   * A different service's dropdown opened, or the last one shut.
   *
   * The page re-measures its scroll room on this. It cannot rely on watching
   * <main> resize alone: swapping between two services whose panels happen to
   * render the same height — two services with the same option sets, which is
   * ordinary — changes which row is open without changing the page's height at
   * all, and the room would stay measured from the row that just closed.
   */
  (e: 'openChange'): void
}>()

const { t } = useI18n()

type View = 'byService' | 'everyVariant'
const view = ref<View>('byService')

/**
 * Which service currently has an option LIST open, owned here so only one ever
 * is — the merchant app's `openDropdownId`. Two lists open at once on a phone
 * pushes the second one off the bottom of the screen.
 *
 * Not "which service is expanded" any more: every service with variants shows
 * its selectors from the start, and this governs only the list behind one of
 * them.
 */
const openServiceId = ref<number | null>(null)

/** Switching views leaves no dropdown open behind the list you just left. */
watch(view, () => {
  openServiceId.value = null
})

watch(openServiceId, () => emit('openChange'))

const groups = computed(() => buildServiceGroups(props.categoryTree ?? null, props.services))

/* ------------------------------------------------------------ drilling down */

/**
 * Every category currently unfolded, in any branch.
 *
 * A set, not a single chain. Opening one category never folds another: two
 * branches can be open at once, and a category opened deep inside one leaves
 * every other exactly as the client left it. Nothing is replaced and nothing
 * snaps shut behind them; the list simply grows, which is the trade taken
 * deliberately.
 */
const openIds = ref<number[]>([])

/**
 * The most recently opened chain, and the only thing the breadcrumb can mean
 * once several branches are open at once.
 *
 * It is a "where you just went" trail rather than a description of the whole
 * tree — no single line could describe that any more — and what it buys is one
 * tap out of the branch you are actually in.
 */
const path = ref<ServiceGroup[]>([])

/** The catalog changed underneath us; ids and a trail into the old one mean nothing. */
watch(groups, () => {
  openIds.value = []
  path.value = []
})

/** Open a category, or fold it and everything under it if it is already open. */
function toggleGroup({ group, trail }: { group: ServiceGroup; trail: ServiceGroup[] }) {
  if (openIds.value.includes(group.id)) {
    // The whole subtree, not just this node: leaving descendants flagged open
    // makes re-opening this one spring branches back that were already shut.
    const folding = new Set(groupIdsUnder(group))
    openIds.value = openIds.value.filter((id) => !folding.has(id))
    path.value = trail.slice(0, -1)
  } else {
    openIds.value = [...openIds.value, group.id]
    path.value = trail
  }
  // A variant dropdown left open belongs to whatever just moved.
  openServiceId.value = null
}

/**
 * Collapse to a crumb: `0` folds this trail entirely, `n` keeps its first n
 * levels. Only this trail — a branch the client opened elsewhere is not part of
 * what the crumbs describe, so it is left alone.
 *
 * NOT named `navigateTo`, which is Nuxt's own auto-import. Declaring that name
 * here would make unimport treat it as user-provided and withhold the real one
 * from this entire file — see tests/lint/autoImportShadowing.test.ts, which
 * caught exactly this.
 */
function climbTo(depth: number) {
  const folding = new Set(path.value.slice(depth).flatMap(groupIdsUnder))
  openIds.value = openIds.value.filter((id) => !folding.has(id))
  path.value = path.value.slice(0, depth)
  openServiceId.value = null
}

/**
 * Back folds the tree up one level before it leaves the page.
 *
 * Opening a category is a move the client expects to be able to undo, so the
 * back gesture has to treat it as one — otherwise someone four levels in swipes
 * back and lands outside the shop entirely, having asked to close one category.
 * Registered on mount, so it sits above the layout's handler and is offered the
 * gesture first; returning false when nothing is open hands it straight back.
 */
onMounted(() => {
  const unregister = registerSwipeBackHandler(() => {
    if (path.value.length > 0) {
      climbTo(path.value.length - 1)
      return true
    }
    // The trail is spent but branches elsewhere are still open — there is no
    // "last one" left to undo, so fold the tree rather than let the gesture
    // leave the page with the catalog hanging open behind it.
    if (openIds.value.length > 0) {
      openIds.value = []
      return true
    }
    return false
  })
  onUnmounted(unregister)
})

/** An empty tree is a normal answer — fall back to the flat list (API doc §7a). */
const grouped = computed(() => groups.value.length > 0)

/**
 * The tree has not answered yet, so which arrangement applies is still unknown.
 * Draw neither: the grouped list is what will win, and rendering the ungrouped
 * one first shows every service at once and then collapses it. A refresh with a
 * tree already in hand is not awaiting anything — it keeps what it has.
 */
const awaitingCategories = computed(() => !!props.categoriesLoading && !props.categoryTree)

const combinations = computed(() => serviceCombinations(props.services))

const isSelected = (variantId: number) => props.selectedIds.includes(variantId)

function durationLabel(minutes: number): string {
  const split = splitDuration(minutes)
  const parts: string[] = []
  if (split.hours > 0) parts.push(`${split.hours}${NBSP}${t('booking.hoursShort')}`)
  if (split.minutes > 0 || split.hours === 0) {
    parts.push(`${split.minutes}${NBSP}${t('booking.minutesShort')}`)
  }
  return parts.join(' ')
}

const priceLabel = (value: number) => `${formatPrice(value)}${NBSP}${t('booking.currency')}`

/**
 * The flat view names the service on every row, because "Классическая" on its
 * own does not say what is being bought once the grouping is gone.
 */
function combinationLabel(serviceName: string, variantName: string): string {
  return variantName === serviceName ? serviceName : `${serviceName} · ${variantName}`
}

/** Only worth offering when at least one service actually has a choice to flatten. */
const canFlatten = computed(() => combinations.value.length > props.services.length)
</script>

<template>
  <div>
    <p v-if="services.length === 0" class="py-8 text-center text-sm text-fg-muted">
      {{ t('booking.noServices') }}
    </p>

    <template v-else>
      <!--
        The view switch, not a filter — it changes how the same catalog is
        drawn, never what is in it, and never the selection. Hidden entirely
        when every service has a single variant, since both views would then
        render the identical list.
      -->
      <div v-if="canFlatten" class="mb-1 flex justify-end">
        <div class="flex gap-1 text-sm">
          <button
            type="button"
            class="rounded-lg px-2.5 py-1 transition-colors"
            :class="view === 'byService' ? 'bg-surface-raised text-fg' : 'text-fg-subtle'"
            :aria-pressed="view === 'byService'"
            @click="view = 'byService'"
          >
            {{ t('booking.viewByService') }}
          </button>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1 transition-colors"
            :class="view === 'everyVariant' ? 'bg-surface-raised text-fg' : 'text-fg-subtle'"
            :aria-pressed="view === 'everyVariant'"
            @click="view = 'everyVariant'"
          >
            {{ t('booking.viewEveryVariant') }}
          </button>
        </div>
      </div>

      <!--
        By service, arranged as the master filed them. The trail is a collapse
        control, not a navigator: the tree below shows where you are already, so
        what the crumbs add is a way out of a deep branch in one tap.
      -->
      <template v-if="view === 'byService' && grouped">
        <ServiceCrumbs
          :path="path"
          :root-label="t('booking.services')"
          :unfiled-label="t('booking.otherCategory')"
          @navigate="climbTo"
        />

        <div class="divide-y divide-border">
          <ServiceTreeNode
            v-for="group in groups"
            :key="group.id"
            :group="group"
            :trail="[group]"
            :open-ids="openIds"
            :selected-ids="selectedIds"
            :open-service-id="openServiceId"
            @toggle="emit('toggle', $event)"
            @add="emit('add', $event)"
            @remove="emit('remove', $event)"
            @open="openServiceId = $event"
            @navigate="toggleGroup"
          />
        </div>
      </template>

      <!--
        By service, ungrouped: the shop filed nothing, or the tree failed. Held
        back while one is still in flight — see `awaitingCategories`. Nothing is
        drawn in its place on purpose: a placeholder for a request this short is
        one more thing that appears and vanishes.
      -->
      <div v-else-if="view === 'byService' && !awaitingCategories" class="divide-y divide-border">
        <ServiceRow
          v-for="service in services"
          :key="service.serviceId"
          :service="service"
          :selected-ids="selectedIds"
          :open-service-id="openServiceId"
          @toggle="emit('toggle', $event)"
          @add="emit('add', $event)"
          @remove="emit('remove', $event)"
          @open="openServiceId = $event"
        />
      </div>

      <!--
        Every combination, flat. Grouping is dropped here by design.

        Conditioned on the view rather than closing the chain with a bare
        `v-else`: as an else it also caught "by service, but the tree has not
        answered yet", so awaiting the tree rendered every service × every
        variant at once — the most expanded thing this component can draw —
        and then collapsed it. Both by-service branches declining must leave
        nothing on screen, which only an explicit test for this view does.
      -->
      <ul v-else-if="view === 'everyVariant'" class="divide-y divide-border">
        <li v-for="row in combinations" :key="row.variant.variantId">
          <button
            type="button"
            class="flex w-full items-start gap-3 py-3 text-left"
            :aria-pressed="isSelected(row.variant.variantId)"
            @click="emit('toggle', row.variant.variantId)"
          >
            <span
              class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors"
              :class="isSelected(row.variant.variantId) ? 'border-action bg-action' : 'border-border'"
            >
              <svg
                v-if="isSelected(row.variant.variantId)"
                class="h-3 w-3 text-action-fg"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fill-rule="evenodd"
                  d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0l-3.5-3.5a1 1 0 1 1 1.4-1.4l2.8 2.8 6.8-6.8a1 1 0 0 1 1.4 0Z"
                  clip-rule="evenodd"
                />
              </svg>
            </span>

            <span class="min-w-0 flex-1 break-words text-base text-fg">
              {{ combinationLabel(row.serviceName, row.variant.variantName) }}
            </span>

            <span class="shrink-0 text-right">
              <span class="block text-base text-fg">{{ priceLabel(row.variant.price) }}</span>
              <span class="mt-0.5 block text-sm text-fg-muted">
                {{ durationLabel(row.variant.durationMinutes) }}
              </span>
            </span>
          </button>
        </li>
      </ul>
    </template>
  </div>
</template>

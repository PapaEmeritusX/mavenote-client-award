<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { ServiceOptionSet, ShopService } from '~/types/api/client'
import { chosenCountOf, serviceLineLabel } from '~/lib/serviceTree'
import {
  cheapestChoice,
  choiceForVariant,
  hasOptionSets,
  isOptionAvailable,
  matchVariant,
  sortedOptionSets,
  unansweredSets,
  type OptionChoice,
} from '~/lib/serviceOptions'
import { formatPrice, splitDuration, NBSP } from '~/lib/booking'

/**
 * One service, with its choice already on screen.
 *
 * It asks one question per option set — "Длина волос", "Стиль" — through the
 * same dropdown control the merchant app uses, and resolves the answers to a
 * variant. That is the shape of the data: variants are the generated product of
 * the sets, so a client choosing between nine of them is really answering two
 * questions, and listing all nine asks them to do the crossing themselves.
 *
 * An option the master has taken out of sale entirely — every variant behind it
 * deactivated — is not listed at all; there is nothing to reach. One that is
 * merely incompatible with the other answers so far is listed and disabled,
 * because it is still reachable by changing those answers, and an entry that
 * vanished as you touched another dropdown would give no hint of that.
 *
 * The resolved variant is then added explicitly. A service may be added more
 * than once with different answers, which is why this is an "add" and not a
 * selection that swaps.
 *
 * **The selectors are behind a disclosure: tap the row, then choose.** Twenty
 * services should read as twenty rows rather than twenty forms, and with the
 * selectors always open a catalog of any size was a wall of controls before the
 * client had chosen anything to look at.
 *
 * This has been both ways round, and the first attempt at collapsing it failed
 * for a specific reason worth not repeating. A row with a choice looked exactly
 * like a row without one — a chevron and an "от" before the price were the only
 * difference — so a client with no reason to suspect a choice never tapped, and
 * booked the cheapest variant of a service they thought had one form.
 *
 * So the row now says what is inside it: `choicesHint` names the questions
 * ("Длина волос · Стиль"), or says plainly that there are options when the
 * service has variants but no sets to name. That is one muted line against the
 * several controls it replaces, and unlike a chevron it cannot be mistaken for
 * decoration.
 *
 * Only one row unfolds at a time, across the whole catalog — the same
 * `openServiceId` slot that already meant "the row being worked in" — so the
 * page never holds two open forms at once.
 */
const props = defineProps<{
  service: ShopService
  selectedIds: number[]
  /**
   * Which service the client is currently working in — and therefore the one
   * row whose selectors are unfolded. Lifted so only one is, ever: two open
   * forms at once pushes the second off the bottom of a phone.
   */
  openServiceId: number | null
}>()

const emit = defineEmits<{
  (e: 'toggle', variantId: number): void
  (e: 'add', variantId: number): void
  (e: 'remove', variantId: number): void
  (e: 'open', serviceId: number | null): void
}>()

const { t } = useI18n()

/** This row is the one being worked in, and owns the only list that may open. */
const owningOpenList = computed(() => props.openServiceId === props.service.serviceId)
const sets = computed(() => sortedOptionSets(props.service))
const structured = computed(() => hasOptionSets(props.service))
const single = computed(() => props.service.variants.length === 1)
const chosenCount = computed(() => chosenCountOf(props.service, props.selectedIds))
const isSelected = (variantId: number) => props.selectedIds.includes(variantId)

/**
 * Stands in for an option set id so the bare-variant list shares `openSetId`
 * and the one-list-at-a-time rule. Negative because option set ids come from
 * the database and are positive, so it can never collide with a real one.
 */
const VARIANT_LIST = -1

/** The answers so far, and which dropdown is showing its options. */
const choice = ref<OptionChoice>({})
const openSetId = ref<number | null>(null)

/**
 * The selectors start on a complete, sellable combination rather than an empty
 * form: whatever this service already has selected, else the cheapest — which
 * is the figure the row advertises, so the two never disagree on first sight.
 *
 * Keyed on the service rather than run once on mount, because these rows are
 * recycled: `v-for` reuses a component instance when the catalog behind it
 * changes, and answers left over from the previous service resolve to a variant
 * this one does not sell.
 */
watch(
  () => props.service,
  () => {
    const already = props.service.variants.find((v) => isSelected(v.variantId))
    choice.value = already
      ? choiceForVariant(props.service, already.variantId)
      : cheapestChoice(props.service)
    openSetId.value = null
  },
  { immediate: true },
)

/** Another service took the open list; this row's must shut. */
watch(owningOpenList, (mine) => {
  if (!mine) openSetId.value = null
})

/**
 * Touching a selector claims the catalog-wide slot for this row and keeps it —
 * closing the list does not hand it back. The slot means "the row being worked
 * in", not "the row with something open", because it also anchors the page's
 * scroll room, and releasing it on close collapsed that room mid-interaction.
 * Another row claiming it is what ends the turn.
 */
function toggleSet(optionSetId: number) {
  openSetId.value = openSetId.value === optionSetId ? null : optionSetId
  emit('open', props.service.serviceId)
}

const matched = computed(() => matchVariant(props.service, choice.value))
const missing = computed(() => unansweredSets(props.service, choice.value))

/**
 * How many of the resolved combination are already booked. Once it is above
 * zero the Add button gives way to the stepper, so the same control that added
 * the first one adds the second.
 */
const matchedCount = computed(() => {
  const variant = matched.value
  if (!variant) return 0
  return props.selectedIds.filter((id) => id === variant.variantId).length
})

/** Nothing sells in this combination — real, since the product can have holes. */
const unsellable = computed(() => structured.value && missing.value.length === 0 && !matched.value)

function optionName(set: ServiceOptionSet): string | null {
  const id = choice.value[set.optionSetId]
  return set.options.find((o) => o.optionId === id)?.name ?? null
}

function pick(set: ServiceOptionSet, optionId: number) {
  if (!isOptionAvailable(props.service, choice.value, set.optionSetId, optionId)) return
  choice.value = { ...choice.value, [set.optionSetId]: optionId }
  openSetId.value = null
  // The slot is deliberately NOT released here. It is what the page's scroll
  // room is anchored to, and dropping it the moment an option is picked
  // collapsed the room out from under someone who had scrolled into it — the
  // page lurched back up as they answered. The row keeps it until another row
  // takes it.
}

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
 * One entry per booked occurrence, so a variant chosen three times counts
 * three. Mapping the selection rather than filtering the catalog is what keeps
 * the repeats: the row's price and duration are what this service adds to the
 * booking, and a service booked three times adds three times as much.
 */
const chosenVariants = computed(() => {
  const byId = new Map(props.service.variants.map((v) => [v.variantId, v]))
  return props.selectedIds.flatMap((id) => {
    const variant = byId.get(id)
    return variant ? [variant] : []
  })
})

/**
 * What the bare-variant selector reads when shut: the chosen variants, or null
 * for the caller to fall back to "Выберите".
 *
 * Deduplicated, because a variant chosen three times is still one name — the
 * count belongs to the badge and the summary, not to a label that has to fit on
 * one truncated line.
 */
const chosenVariantsLabel = computed(() => {
  const names = [...new Set(chosenVariants.value.map((v) => v.variantName))]
  return names.length > 0 ? names.join(', ') : null
})

/** Chosen figures if there are any, else the cheapest as a "from". */
const rowPrice = computed(() =>
  chosenVariants.value.length > 0
    ? chosenVariants.value.reduce((sum, v) => sum + v.price, 0)
    : Math.min(...props.service.variants.map((v) => v.price)),
)

const rowDuration = computed(() => {
  if (chosenVariants.value.length > 0) {
    return chosenVariants.value.reduce((sum, v) => sum + v.durationMinutes, 0)
  }
  const cheapest = [...props.service.variants].sort((a, b) => a.price - b.price)[0]
  return cheapest?.durationMinutes ?? 0
})

const showsFrom = computed(() => !single.value && chosenVariants.value.length === 0)

/**
 * Second line: the service's own description, always. It used to switch to
 * the chosen variant names once something was selected, but that read as the
 * description mutating on tap — and on a single-variant service the variant
 * names the service, so the line simply echoed the title above it. What was
 * chosen is already carried by the count badge, the row's own price and
 * duration, and the itemised summary below; the description stays put.
 */
const subtitle = computed(() => props.service.shortDescription)

/**
 * What the questions are, named in the row so a client can see there is
 * something to answer before deciding whether to open it.
 *
 * The set names where there are sets — they are the master's own words for the
 * choice — and a plain statement otherwise, because a service with several
 * unnamed variants still has a choice in it and is the case the first collapsed
 * version got wrong.
 */
const choicesHint = computed(() => {
  if (single.value) return null
  const names = sets.value.map((set) => set.name).filter(Boolean)
  return names.length ? names.join(' · ') : t('booking.hasOptions')
})

/**
 * A single-variant row IS the choice, so tapping it adds or clears the service.
 *
 * Anything with a choice in it unfolds instead, and folds again on a second tap.
 * Taking the catalog-wide slot is what closes whichever row had it, so opening
 * one never leaves two forms on the page.
 */
function tapRow() {
  const [only] = props.service.variants
  if (single.value && only) {
    emit('toggle', only.variantId)
    return
  }
  emit('open', owningOpenList.value ? null : props.service.serviceId)
}

function addMatched() {
  if (matched.value) emit('add', matched.value.variantId)
}

function removeMatched() {
  if (matched.value) emit('remove', matched.value.variantId)
}

/** The combination as the client answered it, for the stepper's screen-reader labels. */
const matchedLabel = computed(() =>
  matched.value ? serviceLineLabel(props.service.serviceName, matched.value.variantName) : '',
)
</script>

<template>
  <!--
    `data-service-open` is a measurement hook, not styling. The shop page
    measures from this row to the end of the content to work out how much scroll
    room the page still needs, so that an open option list can always be dragged
    clear of Telegram's chrome and the Continue bar. Undefined rather than
    `false` when shut: Vue writes a `false` on a data-* attribute out as the
    string "false", which still matches `[data-service-open]`.

    Tracks the row being worked in, not just a literally-open list. Answering a
    question shuts the list; anchoring on that alone made the room vanish mid-
    interaction and snapped the page back up. Owning the slot outlasts the list,
    which is what keeps the room steady while the client picks, re-picks and
    then reaches the Add button below.

    `openSetId` is checked too because it is set locally a tick before the
    parent hands this row the slot.
  -->
  <div
    class="py-3"
    :data-service-open="owningOpenList || openSetId !== null ? '' : undefined"
  >
    <!--
      Always a button now. On a single-variant row it is the choice itself; on
      any other it is the disclosure. `aria-pressed` and `aria-expanded` say
      which, so the two never announce as the same control.
    -->
    <button
      type="button"
      class="flex w-full items-start gap-3 text-left"
      :aria-pressed="single ? chosenCount > 0 : undefined"
      :aria-expanded="single ? undefined : owningOpenList"
      @click="tapRow"
    >
      <!--
        A tick when the row is one plain choice, a count whenever it stands for
        more than one booking — several variants, or the same variant repeated
        from the summary below. A single-variant service can reach a count too,
        so `single` alone is not the test.
      -->
      <span
        class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-medium transition-colors"
        :class="chosenCount > 0 ? 'border-action bg-action text-action-fg' : 'border-border text-transparent'"
      >
        <svg
          v-if="chosenCount === 1 && single"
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
        <template v-else-if="chosenCount > 0">{{ chosenCount }}</template>
      </span>

      <span class="min-w-0 flex-1">
        <span class="block text-base text-fg">{{ service.serviceName }}</span>
        <span v-if="subtitle" class="mt-0.5 block break-words text-sm text-fg-muted">
          {{ subtitle }}
        </span>
        <!--
          The questions this row holds, named. Truncated rather than wrapped: it
          is a hint that there is something here, not the choice itself, and a
          service with four option sets should not be three lines tall in a
          collapsed list.
        -->
        <span v-if="choicesHint" class="mt-0.5 block truncate text-sm text-fg-subtle">
          {{ choicesHint }}
        </span>
      </span>

      <span class="shrink-0 text-right">
        <!--
          The gap after "от" is a non-breaking space, not a plain one: Vue's
          whitespace condensing drops a trailing space inside the span, and the
          label rendered as "от50 000". It also keeps "от" from being left
          stranded at the end of a wrapped line, which is why the price and its
          currency are joined the same way.
        -->
        <span class="block text-base text-fg">
          <span v-if="showsFrom" class="text-fg-muted">{{ t('booking.from') }}&nbsp;</span>{{ priceLabel(rowPrice) }}
        </span>
        <span class="mt-0.5 block text-sm text-fg-muted">{{ durationLabel(rowDuration) }}</span>
      </span>

      <!--
        Second signal, not the only one — the hint under the name is what
        actually says there is a choice here. This says which way it will move.
      -->
      <ChevronDown
        v-if="!single"
        :size="18"
        class="mt-1 shrink-0 text-fg-subtle transition-transform"
        :class="{ 'rotate-180': owningOpenList }"
        aria-hidden="true"
      />
    </button>

    <!-- The choice, unfolded. Only the row holding the catalog-wide slot has one. -->
    <div v-if="!single && owningOpenList" class="mt-3 space-y-3 pl-8">
      <!-- One dropdown per option set, in the master's order. -->
      <div v-for="set in sets" :key="set.optionSetId">
        <p class="mb-1 text-sm text-fg-muted">
          {{ set.name }}
          <span v-if="set.isRequired" aria-hidden="true">*</span>
        </p>

        <button
          type="button"
          class="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors"
          :class="openSetId === set.optionSetId ? 'border-border-strong bg-surface-raised' : 'border-border'"
          :aria-expanded="openSetId === set.optionSetId"
          @click="toggleSet(set.optionSetId)"
        >
          <span
            class="min-w-0 flex-1 truncate text-base"
            :class="optionName(set) ? 'text-fg' : 'text-fg-subtle'"
          >
            {{ optionName(set) ?? t('booking.chooseOption') }}
          </span>
          <svg
            class="h-4 w-4 shrink-0 text-fg-subtle transition-transform"
            :class="{ 'rotate-180': openSetId === set.optionSetId }"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fill-rule="evenodd"
              d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z"
              clip-rule="evenodd"
            />
          </svg>
        </button>

        <div
          v-if="openSetId === set.optionSetId"
          class="mt-1.5 max-h-56 overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface"
        >
          <button
            v-for="option in set.options"
            :key="option.optionId"
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors"
            :class="[
              choice[set.optionSetId] === option.optionId ? 'bg-surface-raised' : '',
              isOptionAvailable(service, choice, set.optionSetId, option.optionId)
                ? 'text-fg'
                : 'cursor-not-allowed text-fg-subtle opacity-50',
            ]"
            :disabled="!isOptionAvailable(service, choice, set.optionSetId, option.optionId)"
            @click="pick(set, option.optionId)"
          >
            <span class="min-w-0 flex-1 break-words text-base">{{ option.name }}</span>
            <svg
              v-if="choice[set.optionSetId] === option.optionId"
              class="h-4 w-4 shrink-0 text-fg"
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
          </button>
        </div>
      </div>

      <!--
        A service whose variants carry no option sets: the sets cannot be
        reconstructed, so the variants are offered as themselves.
      -->
      <div v-if="!structured">
        <!--
          Behind a selector, exactly like an option set. The list itself is a
          scroller up to 14rem tall; rendering one per service in a sixty-service
          catalog is the "twenty forms" problem back again, and the point of
          showing selectors up front is that a choice is VISIBLE, not that every
          option is.
        -->
        <button
          type="button"
          class="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors"
          :class="openSetId === VARIANT_LIST ? 'border-border-strong bg-surface-raised' : 'border-border'"
          :aria-expanded="openSetId === VARIANT_LIST"
          @click="toggleSet(VARIANT_LIST)"
        >
          <span
            class="min-w-0 flex-1 truncate text-base"
            :class="chosenVariants.length > 0 ? 'text-fg' : 'text-fg-subtle'"
          >
            {{ chosenVariantsLabel ?? t('booking.chooseOption') }}
          </span>
          <svg
            class="h-4 w-4 shrink-0 text-fg-subtle transition-transform"
            :class="{ 'rotate-180': openSetId === VARIANT_LIST }"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fill-rule="evenodd"
              d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z"
              clip-rule="evenodd"
            />
          </svg>
        </button>

        <div
          v-if="openSetId === VARIANT_LIST"
          class="mt-1.5 max-h-56 overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface"
        >
        <button
          v-for="variant in service.variants"
          :key="variant.variantId"
          type="button"
          class="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors"
          :class="isSelected(variant.variantId) ? 'bg-surface-raised' : ''"
          :aria-pressed="isSelected(variant.variantId)"
          @click="emit('toggle', variant.variantId)"
        >
          <span
            class="flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors"
            :class="isSelected(variant.variantId) ? 'border-action bg-action' : 'border-border'"
          >
            <svg
              v-if="isSelected(variant.variantId)"
              class="h-2.5 w-2.5 text-action-fg"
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
            <span class="min-w-0 flex-1 break-words text-base text-fg">{{ variant.variantName }}</span>
            <span class="shrink-0 text-base text-fg">{{ priceLabel(variant.price) }}</span>
          </button>
        </div>
      </div>

      <!-- What the answers add up to, and the action that commits them. -->
      <div v-if="structured" class="flex items-center justify-between gap-3 pt-0.5">
        <span v-if="matched" class="text-base text-fg">
          {{ priceLabel(matched.price) }}
          <span class="text-sm text-fg-muted">· {{ durationLabel(matched.durationMinutes) }}</span>
        </span>
        <span v-else-if="unsellable" class="text-sm text-fg-muted">
          {{ t('booking.combinationUnavailable') }}
        </span>
        <span v-else class="text-sm text-fg-muted">
          {{ t('booking.chooseOption') }}
        </span>

        <!--
          Add until there is one, then step. The same combination can be booked
          up to MAX_PER_VARIANT times — two identical treatments in one visit is
          an ordinary thing to want, and the stepper is the only place in the
          picker that says so.
        -->
        <QuantityStepper
          v-if="matched && matchedCount > 0"
          :count="matchedCount"
          :label="matchedLabel"
          @increment="addMatched"
          @decrement="removeMatched"
        />
        <Button v-else-if="matched" size="sm" @click="addMatched">
          {{ t('booking.add') }}
        </Button>
      </div>
    </div>
  </div>
</template>

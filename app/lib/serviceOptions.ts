import type { ServiceOptionSet, ServiceVariant, ShopService } from '~/types/api/client'

/**
 * Picking a variant one option set at a time.
 *
 * A service's variants are the generated product of its option sets — three
 * hair lengths crossed with three styles is nine variants. Presenting those
 * nine as a list is the wrong shape: the client is not choosing between nine
 * things, they are answering two questions. So the picker asks the questions,
 * and this resolves the answers back to the variant the booking call needs.
 *
 * The same logic the merchant app applies, with one difference: its variants
 * carry `enabled` and it filters on that. The client is only ever sent bookable
 * ones, so there is nothing here to filter.
 */

/** optionSetId → optionId. Partial while the client is still answering. */
export type OptionChoice = Record<number, number>

/**
 * Sets and their options in the order the master arranged them, with dead
 * options dropped.
 *
 * `optionSets` describes the service as configured, but only *bookable*
 * variants are sent — so when a master deactivates every variant behind an
 * option, that option survives in the set while nothing behind it is for sale.
 * It is not a choice that is unavailable right now; it is a choice that no
 * longer exists, and offering it greyed out asks the client to work out which
 * of their other answers to undo to reach something that was never there.
 *
 * Only options in no variant *at all* go. An option that merely clashes with
 * what is currently selected is live and reachable — `isOptionAvailable`
 * disables those in place, so they do not appear and vanish as the other
 * dropdowns change.
 *
 * Sets are never dropped, only thinned: the count of sets is what
 * `matchVariant` compares a combination's length against, and a variant names
 * one option per configured set whether or not this filter liked them.
 *
 * `displayOrder` is authoritative; the array order is not, and sorting here
 * means no caller has to remember that.
 */
export function sortedOptionSets(service: ShopService): ServiceOptionSet[] {
  const live = new Set(service.variants.flatMap((variant) => variant.selectedOptionIds ?? []))

  return [...(service.optionSets ?? [])]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((set) => ({
      ...set,
      options: set.options
        .filter((option) => live.has(option.optionId))
        .sort((a, b) => a.displayOrder - b.displayOrder),
    }))
}

/** A service with no sets is picked from its variant list instead. */
export function hasOptionSets(service: ShopService): boolean {
  return (service.optionSets?.length ?? 0) > 0
}

const idsOf = (variant: ServiceVariant): number[] => variant.selectedOptionIds ?? []

/**
 * The variant that is exactly this combination, or null while the answer is
 * still incomplete.
 *
 * Exact both ways: every chosen option is in the variant, *and* the variant
 * names no option beyond them. Containment alone would match a two-set variant
 * on one answered set, and the client would be shown a price for a combination
 * they had not finished choosing.
 */
export function matchVariant(service: ShopService, choice: OptionChoice): ServiceVariant | null {
  const chosen = Object.values(choice)

  if (!hasOptionSets(service)) return service.variants[0] ?? null
  if (chosen.length !== sortedOptionSets(service).length) return null

  return (
    service.variants.find((variant) => {
      const ids = idsOf(variant)
      return ids.length === chosen.length && chosen.every((id) => ids.includes(id))
    }) ?? null
  )
}

/**
 * Would picking this option leave a combination that exists?
 *
 * Judged against the *other* answers, not this set's own, so changing your mind
 * about hair length does not grey out every style. An option no variant sells
 * in combination with what is already chosen is shown disabled rather than
 * hidden — a missing option reads as a bug, a greyed one reads as unavailable.
 */
export function isOptionAvailable(
  service: ShopService,
  choice: OptionChoice,
  optionSetId: number,
  optionId: number,
): boolean {
  const others = Object.entries(choice)
    .filter(([setId]) => Number(setId) !== optionSetId)
    .map(([, id]) => id)

  return service.variants.some((variant) => {
    const ids = idsOf(variant)
    if (!ids.includes(optionId)) return false
    return others.every((otherId) => ids.includes(otherId))
  })
}

/**
 * The answers a given variant represents — used to fill the dropdowns back in
 * when a client returns to a service they have already added.
 */
export function choiceForVariant(service: ShopService, variantId: number): OptionChoice {
  const variant = service.variants.find((v) => v.variantId === variantId)
  if (!variant) return {}

  const ids = new Set(idsOf(variant))
  const choice: OptionChoice = {}
  for (const set of sortedOptionSets(service)) {
    const option = set.options.find((o) => ids.has(o.optionId))
    if (option) choice[set.optionSetId] = option.optionId
  }
  return choice
}

/**
 * A first answer to every set, so the client sees a price immediately instead
 * of an empty form. The cheapest sellable combination — the same figure the
 * collapsed row advertises as "from", so opening the row does not appear to
 * change the price.
 */
export function cheapestChoice(service: ShopService): OptionChoice {
  if (!hasOptionSets(service)) return {}
  const cheapest = [...service.variants].sort((a, b) => a.price - b.price)[0]
  return cheapest ? choiceForVariant(service, cheapest.variantId) : {}
}

/** Which sets still have no answer. Empty means the combination is complete. */
export function unansweredSets(service: ShopService, choice: OptionChoice): ServiceOptionSet[] {
  return sortedOptionSets(service).filter((set) => choice[set.optionSetId] === undefined)
}

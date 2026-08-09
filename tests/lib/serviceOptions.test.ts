import { describe, expect, it } from 'vitest'
import {
  cheapestChoice,
  choiceForVariant,
  hasOptionSets,
  isOptionAvailable,
  matchVariant,
  sortedOptionSets,
  unansweredSets,
} from '~/lib/serviceOptions'
import type { ShopService } from '~/types/api/client'

/**
 * The shape from the shop card: two required sets, "Длина волос" × "Стиль",
 * crossed into variants. Deliberately given out of display order, and with one
 * combination missing, so the sort and the availability rule both have
 * something to prove.
 */
const SERVICE: ShopService = {
  serviceId: 5,
  serviceName: 'Стрижка',
  shortDescription: 'Стрижка короткое описание',
  optionSets: [
    {
      optionSetId: 65,
      name: 'Стиль',
      description: null,
      isRequired: true,
      displayOrder: 2,
      options: [
        { optionId: 189, name: 'Повседневный', description: null, displayOrder: 3 },
        { optionId: 187, name: 'Свадебный', description: null, displayOrder: 1 },
        { optionId: 188, name: 'Вечерний', description: null, displayOrder: 2 },
      ],
    },
    {
      optionSetId: 64,
      name: 'Длина волос',
      description: null,
      isRequired: true,
      displayOrder: 1,
      options: [
        { optionId: 184, name: 'Короткие', description: null, displayOrder: 1 },
        { optionId: 186, name: 'Длинные', description: null, displayOrder: 3 },
        { optionId: 185, name: 'Средние', description: null, displayOrder: 2 },
      ],
    },
  ],
  variants: [
    { variantId: 320, variantName: 'Короткие + Свадебный', price: 50000, durationMinutes: 45, selectedOptionIds: [184, 187] },
    { variantId: 321, variantName: 'Короткие + Вечерний', price: 50000, durationMinutes: 45, selectedOptionIds: [184, 188] },
    { variantId: 323, variantName: 'Длинные + Свадебный', price: 70000, durationMinutes: 45, selectedOptionIds: [186, 187] },
    { variantId: 324, variantName: 'Длинные + Вечерний', price: 70000, durationMinutes: 45, selectedOptionIds: [186, 188] },
    { variantId: 325, variantName: 'Длинные + Повседневный', price: 70000, durationMinutes: 45, selectedOptionIds: [186, 189] },
  ],
}

const PLAIN: ShopService = {
  serviceId: 8,
  serviceName: 'Борода',
  shortDescription: null,
  variants: [{ variantId: 800, variantName: 'Полная', price: 30000, durationMinutes: 20 }],
}

describe('sortedOptionSets', () => {
  it('orders sets and their options by displayOrder, not array order', () => {
    const sets = sortedOptionSets(SERVICE)
    expect(sets.map((s) => s.name)).toEqual(['Длина волос', 'Стиль'])
    expect(sets[1]!.options.map((o) => o.name)).toEqual(['Свадебный', 'Вечерний', 'Повседневный'])
  })

  /**
   * "Средние" is configured on the service but appears in no variant — every
   * combination behind it was deactivated. It is not a choice that is
   * unavailable in context; it is one that no longer exists.
   */
  it('drops an option that no variant sells', () => {
    expect(sortedOptionSets(SERVICE)[0]!.options.map((o) => o.name)).toEqual([
      'Короткие',
      'Длинные',
    ])
  })

  /**
   * Dropping the set as well would change how many answers a full combination
   * needs, and `matchVariant` compares against exactly that count — every
   * variant would then match nothing.
   */
  it('thins a set rather than removing it', () => {
    const dead: ShopService = {
      ...SERVICE,
      variants: [],
    }
    expect(sortedOptionSets(dead)).toHaveLength(2)
    expect(sortedOptionSets(dead)[0]!.options).toEqual([])
  })

  /**
   * An option that clashes with the *current* answers is still live, and stays
   * on screen — otherwise entries would appear and vanish as the other
   * dropdowns change, with no way to see what to undo.
   */
  it('keeps an option that is merely incompatible right now', () => {
    const styles = sortedOptionSets(SERVICE)[1]!.options.map((o) => o.name)
    expect(styles).toContain('Повседневный')
    expect(isOptionAvailable(SERVICE, { 64: 184 }, 65, 189)).toBe(false)
  })

  it('leaves the source untouched', () => {
    sortedOptionSets(SERVICE)
    expect(SERVICE.optionSets![0]!.name).toBe('Стиль')
  })

  it('is empty for a service with nothing to choose', () => {
    expect(sortedOptionSets(PLAIN)).toEqual([])
    expect(hasOptionSets(PLAIN)).toBe(false)
    expect(hasOptionSets(SERVICE)).toBe(true)
  })
})

describe('matchVariant', () => {
  it('resolves a complete combination', () => {
    expect(matchVariant(SERVICE, { 64: 186, 65: 188 })?.variantId).toBe(324)
  })

  it('does not resolve while a set is unanswered', () => {
    expect(matchVariant(SERVICE, { 64: 186 })).toBeNull()
    expect(matchVariant(SERVICE, {})).toBeNull()
  })

  /** Containment alone would match 323 on one answer and quote a price early. */
  it('requires the variant to name no option beyond the answers', () => {
    const partial = matchVariant(SERVICE, { 64: 186 })
    expect(partial).toBeNull()
  })

  it('answers null for a combination the shop does not sell', () => {
    // Короткие + Повседневный is absent from the catalog.
    expect(matchVariant(SERVICE, { 64: 184, 65: 189 })).toBeNull()
  })

  it('gives a service without sets its only variant', () => {
    expect(matchVariant(PLAIN, {})?.variantId).toBe(800)
  })
})

describe('isOptionAvailable', () => {
  it('is judged against the other sets, never its own', () => {
    // With Короткие chosen, Повседневный sells in no variant.
    expect(isOptionAvailable(SERVICE, { 64: 184 }, 65, 189)).toBe(false)
    expect(isOptionAvailable(SERVICE, { 64: 184 }, 65, 188)).toBe(true)
  })

  /** Changing your mind about length must not be blocked by the current style. */
  it('keeps every option of the set being changed reachable', () => {
    const choice = { 64: 184, 65: 188 }
    expect(isOptionAvailable(SERVICE, choice, 64, 186)).toBe(true)
    expect(isOptionAvailable(SERVICE, choice, 64, 184)).toBe(true)
  })

  it('offers every surviving option when nothing is chosen yet', () => {
    expect(isOptionAvailable(SERVICE, {}, 64, 184)).toBe(true)
    expect(isOptionAvailable(SERVICE, {}, 64, 186)).toBe(true)
  })
})

describe('choiceForVariant', () => {
  it('reads the answers back off a variant', () => {
    expect(choiceForVariant(SERVICE, 325)).toEqual({ 64: 186, 65: 189 })
  })

  it('is empty for a variant that is not this service’s', () => {
    expect(choiceForVariant(SERVICE, 9999)).toEqual({})
  })
})

describe('cheapestChoice', () => {
  it('opens on the combination the row advertised as "from"', () => {
    const choice = cheapestChoice(SERVICE)
    expect(matchVariant(SERVICE, choice)?.price).toBe(50000)
  })

  it('has nothing to answer for a service without sets', () => {
    expect(cheapestChoice(PLAIN)).toEqual({})
  })
})

describe('unansweredSets', () => {
  it('names what is still missing', () => {
    expect(unansweredSets(SERVICE, { 64: 186 }).map((s) => s.name)).toEqual(['Стиль'])
    expect(unansweredSets(SERVICE, { 64: 186, 65: 187 })).toEqual([])
  })
})

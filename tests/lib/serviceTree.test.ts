import { describe, expect, it } from 'vitest'
import {
  UNFILED_GROUP_ID,
  buildServiceGroups,
  chosenCountOf,
  hasChoice,
  lineTotal,
  selectedLines,
  serviceCombinations,
  serviceLineLabel,
} from '~/lib/serviceTree'
import type { ShopCategoryNode, ShopCategoryTree, ShopService } from '~/types/api/client'

function service(id: number, name: string, variants = 1): ShopService {
  return {
    serviceId: id,
    serviceName: name,
    shortDescription: null,
    variants: Array.from({ length: variants }, (_, i) => ({
      variantId: id * 100 + i,
      variantName: `${name} ${i + 1}`,
      price: 1000 * (i + 1),
      durationMinutes: 30 * (i + 1),
    })),
  }
}

function node(partial: Partial<ShopCategoryNode> & { id: number; name: string }): ShopCategoryNode {
  return {
    iconUrl: null,
    displayOrder: 0,
    isActive: true,
    isLeaf: (partial.children ?? []).length === 0,
    depthLevel: 0,
    servicesCount: partial.serviceIds?.length ?? 0,
    serviceIds: null,
    children: [],
    ...partial,
  }
}

function tree(partial: Partial<ShopCategoryTree>): ShopCategoryTree {
  return { categories: [], maxCategoryLevels: 4, uncategorizedServiceIds: [], ...partial }
}

describe('buildServiceGroups', () => {
  /**
   * The tree is ragged, and the API doc says so twice because it is the most
   * commonly misreported bug: "the master built 4 levels but the client shows
   * 2" is expected. Every branch ends wherever its leaf is, since a branch is
   * sent only when its deepest leaf actually sells something — so one branch can
   * carry services at the top level while another runs the full four down.
   *
   * Anything rendering a fixed number of levels, or stopping at
   * `maxCategoryLevels`, gets one of these two branches wrong. This asserts both
   * survive intact from a single call.
   */
  it('keeps branches that end at different depths', () => {
    const shallow = node({ id: 1, name: 'Быстрые', serviceIds: [10], isLeaf: true })
    const deep = node({
      id: 2,
      name: 'L1',
      children: [
        node({
          id: 3,
          name: 'L2',
          depthLevel: 1,
          children: [
            node({
              id: 4,
              name: 'L3',
              depthLevel: 2,
              children: [
                node({ id: 5, name: 'L4', depthLevel: 3, serviceIds: [20], isLeaf: true }),
              ],
            }),
          ],
        }),
      ],
    })

    const groups = buildServiceGroups(tree({ categories: [shallow, deep] }), [
      service(10, 'Экспресс'),
      service(20, 'Ножницы'),
    ])

    // The one-level branch keeps its services where they are.
    expect(groups[0]?.services.map((s) => s.serviceId)).toEqual([10])
    expect(groups[0]?.children).toEqual([])

    // The four-level branch is walked to the bottom, not truncated.
    const leaf = groups[1]?.children[0]?.children[0]?.children[0]
    expect(leaf?.name).toBe('L4')
    expect(leaf?.services.map((s) => s.serviceId)).toEqual([20])
    expect(groups[1]?.totalServices).toBe(1)
  })

  it('answers empty when there is nothing to group by, so the caller falls back to the flat list', () => {
    expect(buildServiceGroups(null, [service(1, 'A')])).toEqual([])
    expect(buildServiceGroups(tree({ categories: [] }), [service(1, 'A')])).toEqual([])
  })

  it('resolves leaf serviceIds against the shop card', () => {
    const services = [service(5, 'Стрижка'), service(8, 'Борода')]
    const groups = buildServiceGroups(
      tree({ categories: [node({ id: 11, name: 'Мужские', serviceIds: [5, 8] })] }),
      services,
    )

    expect(groups).toHaveLength(1)
    expect(groups[0]!.name).toBe('Мужские')
    expect(groups[0]!.services.map((s) => s.serviceId)).toEqual([5, 8])
    expect(groups[0]!.totalServices).toBe(2)
  })

  it('nests, and counts a branch by everything beneath it', () => {
    const services = [service(5, 'A'), service(8, 'B'), service(9, 'C')]
    const groups = buildServiceGroups(
      tree({
        categories: [
          node({
            id: 10,
            name: 'Стрижки',
            depthLevel: 0,
            children: [
              node({ id: 11, name: 'Мужские', depthLevel: 1, serviceIds: [5, 8] }),
              node({ id: 12, name: 'Женские', depthLevel: 1, serviceIds: [9] }),
            ],
          }),
        ],
      }),
      services,
    )

    expect(groups).toHaveLength(1)
    expect(groups[0]!.services).toEqual([])
    expect(groups[0]!.totalServices).toBe(3)
    expect(groups[0]!.children.map((c) => c.name)).toEqual(['Мужские', 'Женские'])
    expect(groups[0]!.children[0]!.depth).toBe(1)
  })

  /**
   * The server prunes against its own catalog. This prunes against the response
   * we actually hold — otherwise a category opens onto nothing.
   */
  it('drops a category naming services the shop card never sent', () => {
    const groups = buildServiceGroups(
      tree({
        categories: [
          node({ id: 11, name: 'Живая', serviceIds: [5] }),
          node({ id: 12, name: 'Пустая', serviceIds: [999] }),
        ],
      }),
      [service(5, 'A')],
    )

    expect(groups.map((g) => g.name)).toEqual(['Живая'])
  })

  it('drops a branch whose every descendant turned out empty', () => {
    const groups = buildServiceGroups(
      tree({
        categories: [
          node({
            id: 10,
            name: 'Ветка',
            children: [node({ id: 11, name: 'Лист', serviceIds: [999] })],
          }),
        ],
      }),
      [service(5, 'A')],
    )

    expect(groups.map((g) => g.name)).not.toContain('Ветка')
    expect(groups.map((g) => g.name)).not.toContain('Лист')
    // Service 5 was named by nothing that survived, so the catch-all keeps it
    // bookable rather than the whole catalog coming back empty.
    expect(groups.map((g) => g.id)).toEqual([UNFILED_GROUP_ID])
  })

  /**
   * The one rule the API doc states outright: a service with no home is a
   * service the client cannot book.
   */
  it('gives every unfiled service a home, listed or not', () => {
    const services = [service(5, 'Filed'), service(21, 'Listed as unfiled'), service(30, 'Orphan')]
    const groups = buildServiceGroups(
      tree({
        categories: [node({ id: 11, name: 'Мужские', serviceIds: [5] })],
        uncategorizedServiceIds: [21],
      }),
      services,
    )

    const unfiled = groups.find((g) => g.id === UNFILED_GROUP_ID)
    expect(unfiled, 'no catch-all group was produced').toBeTruthy()
    // 30 is in neither the tree nor uncategorizedServiceIds, and still lands here.
    expect(unfiled!.services.map((s) => s.serviceId).sort()).toEqual([21, 30])
    expect(unfiled!.name).toBeNull()
  })

  it('adds no catch-all when every service is filed', () => {
    const groups = buildServiceGroups(
      tree({ categories: [node({ id: 11, name: 'Все', serviceIds: [5] })] }),
      [service(5, 'A')],
    )

    expect(groups.some((g) => g.id === UNFILED_GROUP_ID)).toBe(false)
  })

  it('never lists one service twice', () => {
    const groups = buildServiceGroups(
      tree({
        categories: [
          node({ id: 11, name: 'Один', serviceIds: [5] }),
          node({ id: 12, name: 'Два', serviceIds: [5] }),
        ],
        uncategorizedServiceIds: [5],
      }),
      [service(5, 'A')],
    )

    // It may legitimately appear under two categories the master filed it in,
    // but it must not then also fall into the catch-all.
    expect(groups.some((g) => g.id === UNFILED_GROUP_ID)).toBe(false)
  })
})

describe('serviceCombinations', () => {
  it('is every service paired with every one of its variants', () => {
    const rows = serviceCombinations([service(1, 'A', 3), service(2, 'B', 2)])
    expect(rows).toHaveLength(5)
    expect(rows[0]).toMatchObject({ serviceId: 1, serviceName: 'A' })
    expect(rows[0]!.variant.variantId).toBe(100)
    expect(rows[4]!.variant.variantId).toBe(201)
  })

  it('is empty for a catalog with no services', () => {
    expect(serviceCombinations([])).toEqual([])
  })
})

describe('selectedLines', () => {
  const services = [service(1, 'Стрижка', 2), service(2, 'Борода', 1)]

  it('carries the service name alongside the variant', () => {
    expect(selectedLines(services, [101])).toEqual([
      {
        variantId: 101,
        serviceId: 1,
        serviceName: 'Стрижка',
        variantName: 'Стрижка 2',
        quantity: 1,
        price: 2000,
        durationMinutes: 60,
      },
    ])
  })

  /** The whole point of allowing a service to be booked more than once. */
  it('lists a service once per chosen variant', () => {
    const lines = selectedLines(services, [100, 101])
    expect(lines.map((l) => l.variantName)).toEqual(['Стрижка 1', 'Стрижка 2'])
  })

  it('is in catalog order, not tap order', () => {
    expect(selectedLines(services, [200, 100]).map((l) => l.variantId)).toEqual([100, 200])
  })

  it('ignores ids that are not in the catalog', () => {
    expect(selectedLines(services, [999])).toEqual([])
  })

  /**
   * A variant booked repeatedly stays ONE line carrying a quantity — three
   * identical rows would be three things for the client to read and count.
   */
  it('collapses a repeated variant into one line with a quantity', () => {
    const lines = selectedLines(services, [101, 101, 101])
    expect(lines).toHaveLength(1)
    expect(lines[0]!.quantity).toBe(3)
  })

  it('keeps price and duration per unit, not extended', () => {
    const line = selectedLines(services, [101, 101])[0]!
    expect(line.price).toBe(2000)
    expect(line.durationMinutes).toBe(60)
  })

  /** What the client is actually charged, and how long the slot has to be. */
  it('extends a line by its quantity', () => {
    const line = selectedLines(services, [101, 101, 101])[0]!
    expect(lineTotal(line)).toEqual({ price: 6000, durationMinutes: 180 })
  })

  it('leaves a single booking alone', () => {
    const line = selectedLines(services, [101])[0]!
    expect(lineTotal(line)).toEqual({ price: 2000, durationMinutes: 60 })
  })

  /** Repeats of one variant and a different variant coexist as separate lines. */
  it('separates a repeated variant from a different one', () => {
    const lines = selectedLines(services, [100, 101, 101])
    expect(lines.map((l) => [l.variantId, l.quantity])).toEqual([
      [100, 1],
      [101, 2],
    ])
  })
})

describe('hasChoice / chosenCountOf', () => {
  it('calls a single-variant service no choice at all', () => {
    expect(hasChoice(service(1, 'A', 1))).toBe(false)
    expect(hasChoice(service(1, 'A', 2))).toBe(true)
  })

  it('counts how many of a service’s variants are chosen', () => {
    const s = service(1, 'A', 3)
    expect(chosenCountOf(s, [])).toBe(0)
    expect(chosenCountOf(s, [100, 102, 999])).toBe(2)
  })

  /**
   * The badge answers "how many of this am I buying". Counting distinct
   * variants instead would show 1 on a row whose price had just tripled.
   */
  it('counts repeats of one variant, not just distinct variants', () => {
    const s = service(1, 'A', 3)
    expect(chosenCountOf(s, [100, 100, 100])).toBe(3)
    expect(chosenCountOf(s, [100, 100, 101])).toBe(3)
  })
})

describe('serviceLineLabel', () => {
  /**
   * The reason it exists: with option sets the variant is named for the
   * combination, and nothing in that name says which service it belongs to.
   */
  it('carries the service name alongside the combination', () => {
    expect(serviceLineLabel('Стрижка', 'Длинные + Вечерний')).toBe('Стрижка · Длинные + Вечерний')
  })

  /** A single-variant service sends the two identical; "Борода · Борода" is noise. */
  it('does not repeat a name that is already the same', () => {
    expect(serviceLineLabel('Борода', 'Борода')).toBe('Борода')
  })
})

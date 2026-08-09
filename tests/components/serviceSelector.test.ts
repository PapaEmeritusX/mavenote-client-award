import { describe, it, expect } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import ServiceSelector from '~/components/ServiceSelector.vue'
import ServiceCrumbs from '~/components/ServiceCrumbs.vue'
import ServiceRow from '~/components/ServiceRow.vue'
import ServiceTreeNode from '~/components/ServiceTreeNode.vue'
import type { ShopCategoryTree, ShopService } from '~/types/api/client'

/**
 * The selector is three components that only meet at runtime: Nuxt auto-imports
 * them and nothing in the type system checks that any of those names resolve. A
 * template typo would typecheck, build, and then render an empty category on a
 * real phone.
 *
 * These mount the real thing with the real i18n keys stubbed, so a name that
 * does not resolve fails here instead.
 */

function service(id: number, name: string, variants = 1): ShopService {
  return {
    serviceId: id,
    serviceName: name,
    shortDescription: null,
    variants: Array.from({ length: variants }, (_, i) => ({
      variantId: id * 100 + i,
      variantName: `${name} v${i + 1}`,
      price: 1000 * (i + 1),
      durationMinutes: 30,
    })),
  }
}

const SERVICES = [service(5, 'Стрижка', 3), service(8, 'Борода', 1)]

/**
 * Four levels, the platform ceiling: Стрижки › Мужские › Классика › Ножницы.
 * Deliberately at the limit — a tree that only ever nests twice would not
 * exercise the crumb trail past its second entry.
 */
const TREE: ShopCategoryTree = {
  maxCategoryLevels: 4,
  uncategorizedServiceIds: [8],
  categories: [
    {
      id: 10,
      name: 'Стрижки',
      iconUrl: null,
      displayOrder: 0,
      isActive: true,
      isLeaf: false,
      depthLevel: 0,
      servicesCount: 0,
      serviceIds: null,
      children: [
        {
          id: 11,
          name: 'Мужские',
          iconUrl: null,
          displayOrder: 0,
          isActive: true,
          isLeaf: false,
          depthLevel: 1,
          servicesCount: 0,
          serviceIds: null,
          children: [
            {
              id: 12,
              name: 'Классика',
              iconUrl: null,
              displayOrder: 0,
              isActive: true,
              isLeaf: false,
              depthLevel: 2,
              servicesCount: 0,
              serviceIds: null,
              children: [
                {
                  id: 13,
                  name: 'Ножницы',
                  iconUrl: null,
                  displayOrder: 0,
                  isActive: true,
                  isLeaf: true,
                  depthLevel: 3,
                  servicesCount: 1,
                  serviceIds: [5],
                  children: [],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
}

function mountSelector(props: Record<string, unknown> = {}) {
  return mount(ServiceSelector, {
    props: { services: SERVICES, selectedIds: [], ...props },
    global: { components: { ServiceCrumbs, ServiceRow, ServiceTreeNode } },
  })
}

/**
 * The tree row carrying this text. Matched on `aria-expanded`, which only the
 * disclosure rows have — a plain text search would find the breadcrumb's copy of
 * the same name first, since the trail renders above the tree.
 */
function row(wrapper: VueWrapper, text: string) {
  const found = wrapper
    .findAll('button[aria-expanded]')
    .find((b) => b.text().includes(text))
  if (!found) throw new Error(`no tree row containing "${text}"`)
  return found
}

/** The breadcrumb's button for this level. */
function crumb(wrapper: VueWrapper, text: string) {
  const found = wrapper
    .findComponent(ServiceCrumbs)
    .findAll('button')
    .find((b) => b.text().includes(text))
  if (!found) throw new Error(`no crumb containing "${text}"`)
  return found
}

/** Unfold one category after another, down a branch. */
async function open(wrapper: VueWrapper, ...names: string[]) {
  for (const name of names) await row(wrapper, name).trigger('click')
}

describe('ServiceSelector', () => {
  it('falls back to a flat list when there is no tree', () => {
    const wrapper = mountSelector({ categoryTree: null })
    expect(wrapper.findAllComponents(ServiceRow)).toHaveLength(SERVICES.length)
  })

  /**
   * The flicker: the shop card resolves before its tree does, so for one frame
   * the selector held a null tree and drew every service ungrouped — the whole
   * catalog looking expanded — then replaced it with categories.
   *
   * Counting components is not enough, and asserting only that once let a worse
   * version through: the every-variant list is plain `<li>`s and neither
   * component, so a chain falling through to it rendered the entire catalog
   * while satisfying the counts. Assert what is on screen instead.
   */
  it('draws nothing at all while the tree is still in flight', () => {
    const wrapper = mountSelector({ categoryTree: null, categoriesLoading: true })
    expect(wrapper.findAllComponents(ServiceRow)).toHaveLength(0)
    expect(wrapper.findAll('li')).toHaveLength(0)
    for (const s of SERVICES) expect(wrapper.text()).not.toContain(s.serviceName)
  })

  it('groups once the tree lands, without having shown either flat list', async () => {
    const wrapper = mountSelector({ categoryTree: null, categoriesLoading: true })
    expect(wrapper.findAll('li')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Стрижка')

    await wrapper.setProps({ categoryTree: TREE, categoriesLoading: false })
    expect(wrapper.text()).toContain('Стрижки')
    expect(wrapper.text()).toContain('booking.otherCategory')
  })

  /** A tree that 404s or times out must still leave a bookable screen. */
  it('falls back to the flat list once a failed tree stops loading', async () => {
    const wrapper = mountSelector({ categoryTree: null, categoriesLoading: true })
    await wrapper.setProps({ categoriesLoading: false })
    expect(wrapper.findAllComponents(ServiceRow)).toHaveLength(SERVICES.length)
  })

  /** Pull-to-refresh refetches the tree while holding the one already shown. */
  it('keeps the grouped list while a refresh refetches the tree', () => {
    const wrapper = mountSelector({ categoryTree: TREE, categoriesLoading: true })
    expect(wrapper.text()).toContain('Стрижки')
  })

  it('shows only the top level, with no trail, until something is opened', () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    expect(wrapper.text()).toContain('Стрижки')
    expect(wrapper.text()).not.toContain('Мужские')
    // The root crumb alone says nothing, so the trail stays out of the way.
    expect(wrapper.findComponent(ServiceCrumbs).find('div').exists()).toBe(false)
  })

  /**
   * The whole point of expanding in place: what you were looking at does not go
   * away. A drill-down replaces the list at every step, and losing sight of the
   * rest of the catalog to see one branch of it is the worse half of that trade.
   */
  it('keeps every other branch on screen while a category is open', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })

    await open(wrapper, 'Стрижки')
    expect(wrapper.text()).toContain('Мужские')
    // The sibling branch, and the row that was tapped, both still there.
    expect(wrapper.text()).toContain('booking.otherCategory')
    expect(wrapper.text()).toContain('Стрижки')

    await open(wrapper, 'Мужские')
    expect(wrapper.text()).toContain('Классика')
    expect(wrapper.text()).toContain('booking.otherCategory')
  })

  it('opens the trail as soon as anything is', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    await open(wrapper, 'Стрижки')
    expect(wrapper.text()).toContain('booking.services')
  })

  /**
   * The shape of the catalog: four levels of category, and the services hang off
   * the leaf. Asserted at every level, not just the ends — a builder that leaked
   * a descendant's services upward would still pass a test that only checked the
   * root and the bottom, and would put a bookable row on a branch that is
   * supposed to be pure navigation.
   */
  it('shows only categories until the fourth level, where the services are', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })

    for (const step of ['Стрижки', 'Мужские', 'Классика']) {
      expect(wrapper.findAllComponents(ServiceRow)).toHaveLength(0)
      await open(wrapper, step)
    }

    // The leaf, four categories in.
    expect(wrapper.findAllComponents(ServiceRow)).toHaveLength(0)
    await open(wrapper, 'Ножницы')

    expect(wrapper.findAllComponents(ServiceRow)).toHaveLength(1)
    expect(wrapper.text()).toContain('Стрижка')
  })

  /**
   * Opening a second branch leaves the first one open. Nothing the client
   * unfolded is taken back by unfolding something else.
   */
  it('keeps a branch open when another is opened', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    await open(wrapper, 'Стрижки', 'Мужские')
    expect(wrapper.text()).toContain('Классика')

    await open(wrapper, 'booking.otherCategory')
    // The sibling branch unfolded, and the first is untouched all the way down.
    expect(wrapper.text()).toContain('Борода')
    expect(wrapper.text()).toContain('Мужские')
    expect(wrapper.text()).toContain('Классика')
  })

  /** Folding a category folds its subtree, so re-opening it does not spring back. */
  it('re-opens a folded category shut, not as it was left', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    await open(wrapper, 'Стрижки', 'Мужские', 'Классика')
    expect(wrapper.text()).toContain('Ножницы')

    await open(wrapper, 'Стрижки') // fold the whole branch
    expect(wrapper.text()).not.toContain('Мужские')

    await open(wrapper, 'Стрижки') // and back
    expect(wrapper.text()).toContain('Мужские')
    expect(wrapper.text()).not.toContain('Классика')
  })

  it('folds a category shut when it is tapped again', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    await open(wrapper, 'Стрижки', 'Мужские')
    expect(wrapper.text()).toContain('Классика')

    // The row, not the crumb — the tree's own button comes second in the DOM.
    const rows = wrapper.findAll('button[aria-expanded]')
    await rows.find((b) => b.text().includes('Мужские'))!.trigger('click')
    expect(wrapper.text()).not.toContain('Классика')
    expect(wrapper.text()).toContain('Мужские')
  })

  it('collapses to any crumb in the trail', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    await open(wrapper, 'Стрижки', 'Мужские', 'Классика')
    expect(wrapper.text()).toContain('Ножницы')

    await crumb(wrapper, 'Мужские').trigger('click')
    expect(wrapper.text()).toContain('Классика')
    expect(wrapper.text()).not.toContain('Ножницы')

    await crumb(wrapper, 'booking.services').trigger('click')
    // Everything folds, and every top-level branch is still listed.
    expect(wrapper.text()).toContain('Стрижки')
    expect(wrapper.text()).toContain('booking.otherCategory')
    expect(wrapper.text()).not.toContain('Мужские')
  })

  /** A trail into a catalog that has been replaced points at nothing. */
  it('returns to the top when the tree changes underneath it', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    await open(wrapper, 'Стрижки', 'Мужские')
    expect(wrapper.text()).toContain('Классика')

    await wrapper.setProps({ categoryTree: { ...TREE, maxCategoryLevels: 4 } })
    expect(wrapper.text()).toContain('Стрижки')
    expect(wrapper.text()).not.toContain('Классика')
  })

  it('lists every service × variant pair in the flat view', async () => {
    const wrapper = mountSelector({ categoryTree: TREE })
    const switches = wrapper.findAll('button[aria-pressed]')
    await switches[1]!.trigger('click') // "every variant"

    // 3 variants of Стрижка + 1 of Борода.
    expect(wrapper.findAll('li button[aria-pressed]')).toHaveLength(4)
    expect(wrapper.text()).toContain('Стрижка v3')
  })

  it('offers no view switch when nothing has a second variant', () => {
    const wrapper = mountSelector({ services: [service(8, 'Борода', 1)], categoryTree: null })
    expect(wrapper.text()).not.toContain('booking.viewEveryVariant')
  })

  it('says so rather than rendering an empty list', () => {
    const wrapper = mountSelector({ services: [], categoryTree: null })
    expect(wrapper.text()).toContain('booking.noServices')
  })
})

/**
 * A service with variants shows its selectors straight away — no disclosure to
 * find first. What is still deferred is the option LIST behind each selector,
 * and that is what the page's scroll-room hook tracks.
 */
describe('ServiceRow — the choice is behind a disclosure', () => {
  const multi = service(5, 'Стрижка', 3)
  const lone = service(8, 'Борода', 1)

  const mountRow = (openServiceId: number | null = null, svc = multi) =>
    mount(ServiceRow, {
      props: { service: svc, selectedIds: [], openServiceId },
      global: { stubs: { Button: { template: '<button><slot /></button>' } } },
    })

  /** The row header. It carries `aria-expanded` too, so it comes first. */
  const header = (wrapper: VueWrapper) => wrapper.findAll('button')[0]!

  /** The option-set / variant selectors inside the unfolded body. */
  const selectors = (wrapper: VueWrapper) => wrapper.findAll('[aria-expanded]').slice(1)

  const openSelectors = (wrapper: VueWrapper) =>
    selectors(wrapper).filter((el) => el.attributes('aria-expanded') === 'true')

  it('shows no selectors until the row is opened', () => {
    expect(selectors(mountRow())).toHaveLength(0)
  })

  it('shows them once it holds the catalog-wide slot', () => {
    expect(selectors(mountRow(5)).length).toBeGreaterThan(0)
  })

  it('claims the slot on a tap and hands it back on the next', async () => {
    const shut = mountRow()
    await header(shut).trigger('click')
    expect(shut.emitted('open')).toEqual([[5]])

    const open = mountRow(5)
    await header(open).trigger('click')
    expect(open.emitted('open')).toEqual([[null]])
  })

  /**
   * The failure the first collapsed version had, and the reason this one names
   * its choices: a row with a choice looked exactly like a row without one, so
   * nobody tapped and everybody booked the cheapest variant unknowingly.
   */
  it('says on the collapsed row that there is a choice in it', () => {
    expect(mountRow().text()).toContain('booking.hasOptions')
    expect(mountRow(null, lone).text()).not.toContain('booking.hasOptions')
  })

  it('offers no disclosure on a service with one variant', () => {
    expect(mountRow(null, lone).find('[aria-expanded]').exists()).toBe(false)
  })

  /** Both headers are buttons; what they announce is what differs. */
  it('announces the header as a toggle or as a disclosure, never as both', () => {
    expect(mountRow(null, lone).find('button[aria-pressed]').exists()).toBe(true)
    expect(mountRow(null, lone).find('button[aria-expanded]').exists()).toBe(false)

    expect(mountRow().find('button[aria-expanded]').exists()).toBe(true)
    expect(mountRow().find('button[aria-pressed]').exists()).toBe(false)
  })

  it('keeps the option list shut until its own selector is tapped', async () => {
    const wrapper = mountRow(5)
    expect(openSelectors(wrapper)).toHaveLength(0)

    await selectors(wrapper)[0]!.trigger('click')
    expect(openSelectors(wrapper)).toHaveLength(1)
  })

  /**
   * The slot means "the row being worked in", so closing a list keeps it. It
   * anchors the page's scroll room, and handing it back the moment a list shut
   * collapsed that room out from under someone who had scrolled into it.
   */
  it('keeps the slot when the list is tapped shut', async () => {
    const wrapper = mountRow(5)
    await selectors(wrapper)[0]!.trigger('click')
    await selectors(wrapper)[0]!.trigger('click')

    expect(wrapper.emitted('open')).toEqual([[5], [5]])
    expect(openSelectors(wrapper)).toHaveLength(0)
  })
})

/**
 * The shop page measures from a row with an OPEN LIST to the end of the content
 * to decide how much scroll room the page still needs, so a list opened near the
 * bottom of a long catalog can be dragged clear of Telegram's chrome. It finds
 * the row with `querySelector('[data-service-open]')`, which makes this
 * attribute a contract between two files that nothing else checks.
 */
describe('ServiceRow — the scroll-room measurement hook', () => {
  const multi = service(5, 'Стрижка', 3)

  const mountRow = (openServiceId: number | null = null) =>
    mount(ServiceRow, {
      props: { service: multi, selectedIds: [], openServiceId },
      global: { stubs: { Button: { template: '<button><slot /></button>' } } },
    })

  /** A collapsed row needs no room — it is the height the page already laid out. */
  it('does not mark a row nobody has touched', () => {
    expect(mountRow().find('[data-service-open]').exists()).toBe(false)
  })

  it('marks the row once the client is working in it', () => {
    const wrapper = mountRow(5)

    expect(wrapper.find('[data-service-open]').exists()).toBe(true)
    expect(wrapper.findAll('div')[0]!.attributes('data-service-open')).toBe('')
  })

  /**
   * Absent, not "false". Vue writes a `false` on a data-* attribute out as the
   * string "false", and `[data-service-open]` matches on presence alone — so a
   * shut row would measure as the open one and hold the page open permanently.
   */
  /** Room outlasts the list, so answering does not yank the page back up. */
  it('stays marked once the list shuts, while the row is still the active one', async () => {
    const wrapper = mountRow(5)
    // [0] is the row header; the selectors inside the unfolded body follow it.
    const selector = wrapper.findAll('[aria-expanded]')[1]!
    await selector.trigger('click')
    await selector.trigger('click')

    expect(wrapper.findAll('[aria-expanded="true"]')).toHaveLength(1) // the header
    expect(wrapper.find('[data-service-open]').exists()).toBe(true)
  })

  /**
   * Absent, not "false". Vue writes a `false` on a data-* attribute out as the
   * string "false", and `[data-service-open]` matches on presence alone — so an
   * inactive row would measure as the active one and hold the page open.
   */
  it('leaves no attribute behind on a row that was never touched', () => {
    const wrapper = mountRow(null)

    expect(wrapper.find('[data-service-open]').exists()).toBe(false)
    // Asserted on the attribute rather than the markup: the template comment
    // explaining the hook contains the name, so an .html() search finds it
    // whether the attribute is written or not.
    expect(wrapper.findAll('div')[0]!.attributes('data-service-open')).toBeUndefined()
  })

  /** Another service claimed the slot, so this row gives up both list and room. */
  it('lets go when the parent hands the slot elsewhere', async () => {
    const wrapper = mountRow(5)
    await wrapper.find('[aria-expanded]').trigger('click')
    expect(wrapper.find('[data-service-open]').exists()).toBe(true)

    await wrapper.setProps({ openServiceId: 999 })
    expect(wrapper.find('[data-service-open]').exists()).toBe(false)
  })
})

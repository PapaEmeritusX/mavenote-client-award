import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import QuantityStepper from '~/components/QuantityStepper.vue'
import SelectedServices from '~/components/SelectedServices.vue'
import ServiceRow from '~/components/ServiceRow.vue'
import { Button } from '~/components/ui/button'
import { MAX_PER_VARIANT } from '~/lib/booking'
import type { ShopService } from '~/types/api/client'

/**
 * The quantity control, and the one place in the picker that shows it.
 *
 * Mounted for real rather than asserted on in isolation: the stepper sits
 * inside rows that are themselves buttons, and a nested `<button>` is invalid
 * markup that renders but misbehaves on tap. These pin the wiring that keeps it
 * a sibling.
 */
/**
 * Prices are grouped with U+202F and durations joined with it too — see
 * `lib/booking`. Flattened to plain spaces so the assertions stay readable.
 */
const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, ' ')

describe('QuantityStepper', () => {
  const mountStepper = (count: number) =>
    mount(QuantityStepper, { props: { count, label: 'Стрижка' } })

  it('shows the count', () => {
    expect(mountStepper(3).text()).toContain('3')
  })

  it('emits increment and decrement, not a toggle', async () => {
    const wrapper = mountStepper(2)
    const [minus, plus] = wrapper.findAll('button')

    await plus!.trigger('click')
    await minus!.trigger('click')

    expect(wrapper.emitted('increment')).toHaveLength(1)
    expect(wrapper.emitted('decrement')).toHaveLength(1)
  })

  /** The server answers `CLNB_1_5` past this; the button should never get there. */
  it('disables the plus at the cap and leaves the minus alive', () => {
    const wrapper = mountStepper(MAX_PER_VARIANT)
    const [minus, plus] = wrapper.findAll('button')

    expect(plus!.attributes('disabled')).toBeDefined()
    expect(minus!.attributes('disabled')).toBeUndefined()
  })

  it('allows the plus one below the cap', () => {
    const wrapper = mountStepper(MAX_PER_VARIANT - 1)
    expect(wrapper.findAll('button')[1]!.attributes('disabled')).toBeUndefined()
  })

  /**
   * A stepper inside the row button would be a nested button — it renders, and
   * then a tap on the minus also fires the row.
   */
  it('stops its clicks reaching an enclosing row', async () => {
    let rowTaps = 0
    const wrapper = mount(
      {
        components: { QuantityStepper },
        setup: () => ({ onRow: () => { rowTaps++ } }),
        template: `<div @click="onRow"><QuantityStepper :count="2" label="X" /></div>`,
      },
      {},
    )

    await wrapper.findAll('button')[0]!.trigger('click')

    expect(rowTaps).toBe(0)
  })
})

describe('SelectedServices — repeated lines', () => {
  const services: ShopService[] = [
    {
      serviceId: 5,
      serviceName: 'Стрижка',
      shortDescription: null,
      variants: [
        { variantId: 500, variantName: 'Классическая', price: 50000, durationMinutes: 45 },
      ],
    },
  ]

  // Nuxt auto-imports components; a bare mount does not, so the stepper is
  // registered by hand exactly as the other component specs do.
  const mountSelected = (selectedIds: number[]) =>
    mount(SelectedServices, {
      props: { services, selectedIds },
      global: { components: { QuantityStepper } },
    })

  /** One line carrying a quantity, not three rows the client has to count. */
  it('collapses a repeated variant into one line', () => {
    const wrapper = mountSelected([500, 500, 500])
    expect(wrapper.findAll('li')).toHaveLength(1)
  })

  it('counts bookings rather than lines in the header', () => {
    expect(mountSelected([500, 500, 500]).text()).toContain('3')
  })

  /** 45 min × 3 = 2 h 15 min, and 150 000 rather than 50 000. */
  it('extends the totals by the quantity', () => {
    const text = mountSelected([500, 500, 500]).text().replace(/[  ]/g, ' ')
    expect(text).toContain('150 000')
    expect(text).toContain('2 booking.hoursShort 15 booking.minutesShort')
  })

  it('emits add and remove for one occurrence, and clear for the whole line', async () => {
    const wrapper = mountSelected([500, 500])
    // The count is a span, so the line's buttons are: minus, plus, then the ×.
    const buttons = wrapper.findAll('li button')
    expect(buttons).toHaveLength(3)

    await buttons[0]!.trigger('click')
    await buttons[1]!.trigger('click')
    await buttons[2]!.trigger('click')

    expect(wrapper.emitted('remove')).toEqual([[500]])
    expect(wrapper.emitted('add')).toEqual([[500]])
    expect(wrapper.emitted('clear')).toEqual([[500]])
  })

  it('renders nothing when nothing is chosen', () => {
    expect(mountSelected([]).find('section').exists()).toBe(false)
  })
})

describe('ServiceRow — a repeated single-variant service', () => {
  const single: ShopService = {
    serviceId: 8,
    serviceName: 'Борода',
    shortDescription: null,
    variants: [{ variantId: 800, variantName: 'Борода', price: 30000, durationMinutes: 20 }],
  }

  const mountRow = (selectedIds: number[]) =>
    mount(ServiceRow, {
      props: { service: single, selectedIds, openServiceId: null },
      global: { components: { Button, QuantityStepper } },
    })

  /**
   * A single-variant service still reaches a count, because the summary's plus
   * increments any line. The badge must say 3 rather than showing a tick.
   */
  const badge = (selectedIds: number[]) => mountRow(selectedIds).find('button > span')

  it('shows the count, not a tick, once it is booked more than once', () => {
    expect(badge([800, 800, 800]).text()).toBe('3')
    expect(badge([800, 800, 800]).find('svg').exists()).toBe(false)
  })

  it('still ticks a plain single booking rather than writing "1"', () => {
    expect(badge([800]).text()).toBe('')
    expect(badge([800]).find('svg').exists()).toBe(true)
  })

  it('leaves the badge empty when nothing is chosen', () => {
    expect(badge([]).text()).toBe('')
    expect(badge([]).find('svg').exists()).toBe(false)
  })

  /** The row's figures are what this service adds to the booking — 3 × 30 000. */
  it('extends its price and duration by the repeats', () => {
    const text = plain(mountRow([800, 800, 800]).text())
    expect(text).toContain('90 000')
    expect(text).toContain('1 booking.hoursShort')
  })

  it('quotes the unit figures for a single booking', () => {
    const text = plain(mountRow([800]).text())
    expect(text).toContain('30 000')
    expect(text).toContain('20 booking.minutesShort')
  })

  /** Tapping the row is still the plain on/off gesture — it clears the line. */
  it('emits toggle from the row, leaving quantity to the stepper', async () => {
    const wrapper = mountRow([800, 800])
    await wrapper.find('button').trigger('click')

    expect(wrapper.emitted('toggle')).toEqual([[800]])
    expect(wrapper.emitted('add')).toBeUndefined()
  })
})

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import ShopContactTags from '~/components/ShopContactTags.vue'
import type { ShopCard } from '~/types/api/client'

/**
 * The component's only real decision is which of Telegram's three exits a chip
 * takes, so the WebApp is stubbed rather than the whole SDK: `openLink` refuses
 * anything but http(s), `openTelegramLink` is the only one that opens a chat,
 * and a phone number has to bypass both.
 */
const webApp = {
  openLink: vi.fn(),
  openTelegramLink: vi.fn(),
}
let currentWebApp: Partial<typeof webApp> | null = webApp

vi.mock('~/composables/telegram/useTelegram', () => ({
  getWebApp: () => currentWebApp,
}))

const SHOP = {
  shopExternalId: 'x',
  publicCode: '19064167',
  shopName: 'MAVENOTE SHOP',
  description: null,
  categoryName: null,
  location: {
    latitude: '41.3111',
    longitude: '69.2797',
    streetAddress: 'улица Муминова, 4/4',
    city: 'Ташкент',
  },
  phoneNumber: '998946942999',
  telegram: '@thenamelessghoul',
  instagram: '@pardayevkarim',
  websiteLink: null,
  onlineBookingEnabled: true,
  requireConfirmation: true,
  services: [],
} satisfies ShopCard

/**
 * The map panel is stubbed: it pulls in `vue-yandex-maps` and
 * `useRuntimeConfig`, neither of which exists outside the Nuxt runtime, and
 * what this file is about is which chip does what — not what the map draws.
 */
const mountTags = (shop: Partial<ShopCard> = {}) =>
  mount(ShopContactTags, {
    props: { shop: { ...SHOP, ...shop } },
    global: {
      stubs: {
        LazyShopMapPanel: { name: 'ShopMapPanel', props: ['expanded'], template: '<div />' },
      },
    },
  })

beforeEach(() => {
  currentWebApp = webApp
  webApp.openLink.mockClear()
  webApp.openTelegramLink.mockClear()
  vi.spyOn(window, 'open').mockImplementation(() => null)
})

describe('ShopContactTags', () => {
  it('renders one chip per field the shop filled in', () => {
    expect(mountTags().findAll('button')).toHaveLength(4)
    expect(mountTags({ websiteLink: 'salon.uz' }).findAll('button')).toHaveLength(5)
  })

  it('renders nothing at all for a shop with no contacts', () => {
    const wrapper = mountTags({
      location: null,
      phoneNumber: null,
      telegram: null,
      instagram: null,
    })
    expect(wrapper.findAll('button')).toHaveLength(0)
    // No empty strip left behind to space the page out.
    expect(wrapper.find('div').exists()).toBe(false)
  })

  it('shows the salon’s own words, and keeps the number off the chip', () => {
    const labels = mountTags().findAll('button').map((b) => b.text())
    expect(labels).toEqual(['Ташкент', 'booking.phone', '@thenamelessghoul', '@pardayevkarim'])
  })

  it('reveals the number on the first tap, spaced out — and does not dial', async () => {
    const phone = mountTags().findAll('button')[1]!
    expect(phone.attributes('aria-expanded')).toBe('false')

    await phone.trigger('click')

    expect(phone.text()).toBe('+998 94 694 29 99')
    expect(phone.attributes('aria-expanded')).toBe('true')
    expect(window.open).not.toHaveBeenCalled()
  })

  it('dials on the second tap, once the number is on screen', async () => {
    const phone = mountTags().findAll('button')[1]!
    await phone.trigger('click')
    await phone.trigger('click')
    expect(window.open).toHaveBeenCalledWith('tel:+998946942999', '_blank')
  })

  it('falls back to a translated label when there is no city', () => {
    const [location] = mountTags({ location: { ...SHOP.location, city: null } }).findAll('button')
    expect(location!.text()).toBe('booking.onMap')
  })

  it('opens the chat through openTelegramLink, not the web preview', async () => {
    await mountTags().findAll('button')[2]!.trigger('click')
    expect(webApp.openTelegramLink).toHaveBeenCalledWith('https://t.me/thenamelessghoul')
    expect(webApp.openLink).not.toHaveBeenCalled()
  })

  it('opens Instagram through openLink', async () => {
    await mountTags().findAll('button')[3]!.trigger('click')
    expect(webApp.openLink).toHaveBeenCalledWith('https://www.instagram.com/pardayevkarim')
  })

  /**
   * The point of the map panel: tapping the location must not throw the client
   * out of the Mini App, and must not open an overlay either — it expands in
   * place, so the same chips work inside the appointments list's drawer.
   */
  it('expands the map in place rather than leaving for yandex.uz', async () => {
    const wrapper = mountTags()
    // Not mounted until asked for: the map wrapper is a chunk worth deferring.
    expect(wrapper.findComponent({ name: 'ShopMapPanel' }).exists()).toBe(false)

    await wrapper.findAll('button')[0]!.trigger('click')

    expect(wrapper.findComponent({ name: 'ShopMapPanel' }).props('expanded')).toBe(true)
    expect(webApp.openLink).not.toHaveBeenCalled()
    expect(window.open).not.toHaveBeenCalled()
  })

  it('collapses the map on a second tap, without tearing it back down', async () => {
    const wrapper = mountTags()
    const location = wrapper.findAll('button')[0]!

    await location.trigger('click')
    await location.trigger('click')

    expect(wrapper.findComponent({ name: 'ShopMapPanel' }).props('expanded')).toBe(false)
    // Still mounted — rebuilding it would re-fetch every tile.
    expect(wrapper.findComponent({ name: 'ShopMapPanel' }).exists()).toBe(true)
  })

  it('marks the two disclosure chips as expandable, and the links not', async () => {
    const buttons = mountTags({ websiteLink: 'salon.uz' }).findAll('button')
    expect(buttons.map((b) => b.attributes('aria-expanded'))).toEqual([
      'false',
      'false',
      undefined,
      undefined,
      undefined,
    ])
  })

  /** openLink raises WebAppTgUrlInvalid on a tel: url — it must never see one. */
  it('dials without going through openLink', async () => {
    const phone = mountTags().findAll('button')[1]!
    await phone.trigger('click')
    await phone.trigger('click')
    expect(webApp.openLink).not.toHaveBeenCalled()
    expect(window.open).toHaveBeenCalledWith('tel:+998946942999', '_blank')
  })

  it('still opens everything on a client too old to have the openers', async () => {
    currentWebApp = null
    const buttons = mountTags().findAll('button')
    await buttons[2]!.trigger('click')
    await buttons[3]!.trigger('click')
    expect(window.open).toHaveBeenCalledWith('https://t.me/thenamelessghoul', '_blank')
    expect(window.open).toHaveBeenCalledWith('https://www.instagram.com/pardayevkarim', '_blank')
  })
})

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import ShopDetailsDrawer from '~/components/ShopDetailsDrawer.vue'
import type { ShopCard } from '~/types/api/client'

const SHOP = {
  shopExternalId: 'shop-1',
  publicCode: '19064167',
  shopName: 'MAVENOTE SHOP',
  description: null,
  categoryName: null,
  location: null,
  phoneNumber: null,
  telegram: null,
  instagram: null,
  websiteLink: null,
  onlineBookingEnabled: true,
  requireConfirmation: false,
  services: [],
} satisfies ShopCard

const getShop = vi.fn()
const store = reactive<{ shops: Record<string, ShopCard> }>({ shops: {} })

vi.mock('~/composables/client/useShopApi', () => ({ useShopApi: () => ({ getShop }) }))
vi.mock('~/stores/client', () => ({ useClientStore: () => store }))

/** The drawer chrome is vaul's and portals itself; none of it is under test. */
vi.mock('~/components/ui/drawer', () => ({
  Drawer: { name: 'Drawer', template: '<div><slot /></div>' },
  DrawerContent: { name: 'DrawerContent', template: '<div><slot /></div>' },
  DrawerTitle: { name: 'DrawerTitle', template: '<h2><slot /></h2>' },
}))

const mountDrawer = (open: boolean) =>
  mount(ShopDetailsDrawer, {
    props: { modelValue: open, shopRef: 'shop-1' },
    global: {
      stubs: {
        ShopHeader: { name: 'ShopHeader', template: '<div />' },
        ShopWatermark: { name: 'ShopWatermark', template: '<div />' },
      },
    },
  })

beforeEach(() => {
  getShop.mockReset()
  getShop.mockResolvedValue({ success: true, data: SHOP })
  store.shops = {}
})

describe('ShopDetailsDrawer', () => {
  /**
   * The regression this file exists for.
   *
   * The page mounts this component and opens it in the same tick, so `open` is
   * already true when setup runs and never changes. A watcher without
   * `immediate` never fires, no request is made, and the drawer shows "loading"
   * forever — while closing and reopening works, because that finally produces
   * the edge it was waiting for.
   */
  it('fetches the shop when it is mounted already open', async () => {
    mountDrawer(true)
    await nextTick()
    expect(getShop).toHaveBeenCalledWith('shop-1')
  })

  it('fetches nothing while it is closed', async () => {
    mountDrawer(false)
    await nextTick()
    expect(getShop).not.toHaveBeenCalled()
  })

  it('fetches when a closed drawer is opened', async () => {
    const wrapper = mountDrawer(false)
    await wrapper.setProps({ modelValue: true })
    await nextTick()
    expect(getShop).toHaveBeenCalledWith('shop-1')
  })

  /** Two appointments at one salon should not cost two requests. */
  it('does not refetch a shop already in the store', async () => {
    store.shops = { 'shop-1': SHOP }
    mountDrawer(true)
    await nextTick()
    expect(getShop).not.toHaveBeenCalled()
  })

  it('surfaces a failure instead of loading forever', async () => {
    getShop.mockResolvedValue({ success: false, error: { code: 'CLNB_1_1', message: 'nope' } })
    const wrapper = mountDrawer(true)
    await nextTick()
    await nextTick()

    expect(wrapper.text()).toContain('errors.CLNB_1_1')
    // And not under a heading still claiming to be loading.
    expect(wrapper.text()).not.toContain('common.loading')
  })
})

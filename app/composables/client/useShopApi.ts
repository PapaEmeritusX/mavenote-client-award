import { useApi } from '~/composables/useApi'
import { useClientStore } from '~/stores/client'
import type { ShopCard } from '~/types/api/client'

export function useShopApi() {
  const { request } = useApi()
  const store = useClientStore()

  return {
    /**
     * Served even when booking is disabled. Render the "booking unavailable"
     * state from onlineBookingEnabled === false — it is not an error.
     */
    getShop: async (shopRef: string) => {
      const result = await request<ShopCard>(
        `/v0/client/shops/${encodeURIComponent(shopRef)}`,
      )
      // Always cached under the canonical UUID, whichever form was looked up.
      if (result.success) store.cacheShop(result.data)
      return result
    },
  }
}

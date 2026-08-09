import { useApi } from '~/composables/useApi'
import type { ShopCategoryTree } from '~/types/api/client'

export function useShopCategoriesApi() {
  const { request } = useApi()

  return {
    /**
     * The same catalog as the shop card, arranged as the master organized it —
     * API doc §7a. Join its leaf `serviceIds` to the services already in hand
     * rather than refetching them.
     *
     * Deliberately not cached in the client store: it is only ever needed on
     * the one screen that renders it, and it is the half of the catalog most
     * likely to be edited between visits.
     *
     * An empty `categories` is a normal answer, not an error — it means the
     * shop filed nothing, and the caller shows the flat list.
     */
    getCategoryTree: (shopRef: string) =>
      request<ShopCategoryTree>(
        `/v0/client/shops/${encodeURIComponent(shopRef)}/categories/tree`,
      ),
  }
}

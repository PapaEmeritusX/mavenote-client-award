import { defineStore } from 'pinia'
import type { ClientMe, ShopCard } from '~/types/api/client'
import { useAuthStore } from '~/stores/auth'
import { useBookingStore } from '~/stores/booking'
import { meCache } from '~/composables/client/meCache'

/**
 * Memory only. Persisting any of this would leak one Telegram account's data
 * to the next account that opens the app on the same device.
 */
export const useClientStore = defineStore('client', () => {
  const me = ref<ClientMe | null>(null)
  const shops = ref<Record<string, ShopCard>>({})

  const shopExternalId = computed(() => useAuthStore().shopExternalId)
  const onboardingComplete = computed(() => me.value?.onboardingComplete ?? false)
  const phoneVerified = computed(() => me.value?.phoneVerified ?? false)

  const setMe = (value: ClientMe | null) => {
    me.value = value
  }

  const cacheShop = (shop: ShopCard) => {
    shops.value = { ...shops.value, [shop.shopExternalId]: shop }
  }

  const clearClientData = () => {
    me.value = null
    shops.value = {}
    // A re-login (or logout) must never serve a previous account's cached
    // `me` — see composables/client/meCache.ts.
    meCache.invalidate()
    // An in-progress booking belongs to the account that started it.
    useBookingStore().reset()
  }

  return {
    me,
    shops,
    shopExternalId,
    onboardingComplete,
    phoneVerified,
    setMe,
    cacheShop,
    clearClientData,
  }
})

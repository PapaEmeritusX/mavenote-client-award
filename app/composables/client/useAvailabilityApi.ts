import { useApi } from '~/composables/useApi'
import { normalizeAvailability } from '~/composables/client/normalize'
import type {
  ApiResult,
  AvailabilityMonth,
  AvailabilityResponseWire,
  AvailabilitySearchRequest,
} from '~/types/api/client'

export function useAvailabilityApi() {
  const { request } = useApi()

  return {
    /**
     * Slots are already sized for the combined duration of the selected
     * variants. Days beyond the shop's advance-booking window simply are not
     * returned.
     */
    searchSlots: async (
      body: AvailabilitySearchRequest,
    ): Promise<ApiResult<AvailabilityMonth>> => {
      const result = await request<AvailabilityResponseWire>(
        '/v0/client/available-slots/search',
        { method: 'POST', body },
      )
      return result.success
        ? { success: true, data: normalizeAvailability(result.data) }
        : result
    },
  }
}

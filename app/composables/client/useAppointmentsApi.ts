import { useApi } from '~/composables/useApi'
import { normalizeAppointment } from '~/composables/client/normalize'
import type {
  ApiResult,
  AppointmentScope,
  BookRequest,
  ClientAppointment,
  ClientAppointmentWire,
  Page,
  RescheduleRequest,
} from '~/types/api/client'

export function useAppointmentsApi() {
  const { request } = useApi()

  const one = (
    result: ApiResult<ClientAppointmentWire>,
  ): ApiResult<ClientAppointment> =>
    result.success
      ? { success: true, data: normalizeAppointment(result.data) }
      : result

  return {
    /** Branch on data.status: CONFIRMED booked outright, PENDING awaits approval. */
    book: (body: BookRequest) =>
      request<ClientAppointmentWire>('/v0/client/appointments/book', {
        method: 'POST',
        body,
      }).then(one),

    /** Returns an empty page while the phone is unverified. */
    list: async (
      scope: AppointmentScope = 'upcoming',
      page = 0,
      size = 20,
    ): Promise<ApiResult<Page<ClientAppointment>>> => {
      const result = await request<Page<ClientAppointmentWire>>(
        '/v0/client/appointments',
        { query: { scope, page, size } },
      )
      return result.success
        ? {
            success: true,
            data: {
              ...result.data,
              content: (result.data.content ?? []).map(normalizeAppointment),
            },
          }
        : result
    },

    /**
     * The body is optional. With no reason the body is omitted entirely rather
     * than sent as `{ reason: null }` — the doc says an absent body is what makes
     * the backend store its own default text, and a null field is not the same
     * request.
     */
    cancel: (appointmentId: number, reason?: string) =>
      request<ClientAppointmentWire>(
        `/v0/client/appointments/${appointmentId}/cancel`,
        reason ? { method: 'POST', body: { reason } } : { method: 'POST' },
      ).then(one),

    /** A PENDING request cannot be moved (CLNB_4_7) — cancel and rebook. */
    reschedule: (appointmentId: number, body: RescheduleRequest) =>
      request<ClientAppointmentWire>(
        `/v0/client/appointments/${appointmentId}/reschedule`,
        { method: 'POST', body },
      ).then(one),
  }
}

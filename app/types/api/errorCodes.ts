/**
 * Stable error codes from the client booking API. The backend's `message` is
 * localized display text and may change — always branch on `code`.
 *
 * Source: docs/client-booking-api.md §11 (vendored into this repo; the copy
 * that lived in DRIFT-BACKEND/docs/api/ is gone).
 */
export const CLIENT_ERROR_CODES = [
  // Shop
  'CLNB_1_1', // 404 shop not found or inactive
  'CLNB_1_2', // 403 online booking disabled for this shop
  'CLNB_1_3', // 400 shop has no work schedule configured
  'CLNB_1_4', // 400 slot search sent neither variant ids nor a reschedule id
  'CLNB_1_5', // 400 one variant booked more than MAX_PER_VARIANT times
  // Client identity
  'CLNB_2_1', // 403 phone not verified
  'CLNB_2_2', // 400 contact payload invalid, stale, or not yours
  // Relationship
  'CLNB_3_1', // 403 client blocked by this shop
  'CLNB_3_2', // 409 per-shop active-booking limit reached
  'CLNB_3_3', // 409 platform-wide active-booking limit reached (across all shops)
  'CLNB_3_4', // 403 terms/privacy not accepted — send the client back to /onboarding
  // Appointment lifecycle
  'CLNB_4_1', // 409 appointment no longer active
  'CLNB_4_2', // 409 cancellation deadline passed
  'CLNB_4_3', // 409 reschedule deadline passed
  'CLNB_4_4', // 400 too soon (min lead time)
  'CLNB_4_5', // 400 too far ahead (max advance window)
  'CLNB_4_6', // 409 reschedule limit reached
  'CLNB_4_7', // 409 pending request cannot be rescheduled
  // Shared with the merchant surface
  'APPT_2_1', // 404 selected service variant not found
  'APPT_3_1', // 404 appointment not found or not yours
  'APPT_3_5', // 409 slot conflict
  'APPT_3_6', // 400 outside working hours
  'APPT_3_8', // 400 total duration is zero
] as const

export type ClientErrorCode = (typeof CLIENT_ERROR_CODES)[number]

const CODE_SET: ReadonlySet<string> = new Set(CLIENT_ERROR_CODES)

export function isClientErrorCode(value: unknown): value is ClientErrorCode {
  return typeof value === 'string' && CODE_SET.has(value)
}

/**
 * i18n key for a backend error code. Unknown codes fall back to a generic
 * message rather than leaking a raw identifier into the UI.
 */
export function i18nKeyForCode(code: string | null | undefined): string {
  return isClientErrorCode(code) ? `errors.${code}` : 'errors.unknown'
}

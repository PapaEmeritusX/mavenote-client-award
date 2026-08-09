import type { CalendarDate, LocalDateTime, TimeOfDay, WireDate, WireTime } from '~/lib/wire'
import type { ClientErrorCode } from '~/types/api/errorCodes'

/* ── Result envelope ─────────────────────────────────────────────────────
   The client API returns raw JSON with no wrapper, so this envelope is ours,
   not the backend's. It exists so callers never have to try/catch.        */

export interface ApiError {
  /** Stable identifier — branch on this. */
  code: ClientErrorCode | string
  /** e.g. "FORBIDDEN". */
  status: string
  /** Backend-localized display text. Fallback only. */
  message: string
  errors: string[] | null
  httpStatus: number
}

export type ApiResult<T> =
  | { success: true; data: T }
  | { success: false; error: ApiError }

/* ── Auth ────────────────────────────────────────────────────────────── */

export interface ClientLoginResponse {
  token: string
  phoneVerified: boolean
  language: string | null
  firstName: string | null
  /** HMAC-verified deep-link payload, e.g. "shop_<uuid>". Trust this only. */
  startParam: string | null
}

/* ── Me ──────────────────────────────────────────────────────────────── */

export interface ClientMe {
  clientGlobalId: string
  firstName: string | null
  lastName: string | null
  phoneNumber: string | null
  phoneVerified: boolean
  language: string | null
  termsAccepted: boolean
  onboardingComplete: boolean
}

export interface OnboardingProfileRequest {
  firstName: string
  lastName?: string | null
  termsAccepted: boolean
}

export interface PhoneVerifyRequest {
  /** Raw signed payload string from Telegram requestContact(). */
  contactPayload: string
}

/* ── Shop ────────────────────────────────────────────────────────────── */

export interface ShopLocation {
  latitude: string | null
  longitude: string | null
  streetAddress: string | null
  city: string | null
}

export interface ServiceVariant {
  variantId: number
  variantName: string
  /** Minor-unit-free integer, e.g. 150000. */
  price: number
  /** Bookable duration INCLUDING buffer — what a slot actually consumes. */
  durationMinutes: number
  /**
   * One option per option set, identifying which combination this variant is.
   * Optional because a shop card may predate the field; without it the picker
   * falls back to listing variants by name.
   */
  selectedOptionIds?: number[]
}

export interface ServiceOption {
  optionId: number
  name: string
  description: string | null
  displayOrder: number
}

/**
 * One axis of a service's choice — "Длина волос", "Стиль". The variants are the
 * generated product of every set's options, which is why they are picked one
 * set at a time rather than off a list of combinations.
 */
export interface ServiceOptionSet {
  optionSetId: number
  name: string
  description: string | null
  isRequired: boolean
  displayOrder: number
  options: ServiceOption[]
}

export interface ShopService {
  serviceId: number
  serviceName: string
  shortDescription: string | null
  variants: ServiceVariant[]
  /**
   * Absent or empty for a service with nothing to choose. The picker treats
   * either as "no sets" and falls back to listing the variants directly.
   */
  optionSets?: ServiceOptionSet[]
}

/**
 * One node of the shop's service catalog, as the master arranged it.
 * `GET /client/shops/{shopRef}/categories/tree` — API doc §7a.
 *
 * Narrower than the master's own tree: only bookable categories and services
 * survive, and branches with nothing bookable below them are pruned at any
 * depth. `isActive` is therefore always true here.
 */
export interface ShopCategoryNode {
  id: number
  name: string
  iconUrl: string | null
  displayOrder: number
  isActive: boolean
  isLeaf: boolean
  /**
   * 0-based index of this node's level; the deepest possible node has
   * `depthLevel === maxCategoryLevels - 1`. Display data only — recurse on
   * `children`, never on this.
   */
  depthLevel: number
  servicesCount: number
  /** Populated on leaves only; null on branches. Joins to ShopService.serviceId. */
  serviceIds: number[] | null
  children: ShopCategoryNode[]
}

export interface ShopCategoryTree {
  /** Can be empty for a shop whose services are all unfiled. Not an error. */
  categories: ShopCategoryNode[]
  /**
   * How many category levels the platform allows — a **count** (4), not an
   * index. Services render one level below a leaf, so a full path is up to five
   * rendered levels.
   *
   * Nothing here reads it, and that is deliberate rather than an oversight. The
   * tree is **ragged**: every branch ends wherever its leaf is, and different
   * branches end at different levels, because a branch is only sent when its
   * deepest leaf actually sells something. Code that renders a fixed number of
   * levels is therefore wrong for most shops. `serviceTree.ts` recurses on
   * `children` until they run out and treats `depthLevel` as display data,
   * which is what the API doc asks for.
   */
  maxCategoryLevels: number
  /**
   * @deprecated Use `maxCategoryLevels`. Removed once this app and the merchant
   * app have both migrated; optional here so that removal is a no-op.
   *
   * It ships the 0-based *index* (3) while its name reads like a count, so
   * `depth < maxDepth`, or rendering `maxDepth` levels, shows three category
   * levels and silently drops the fourth — which is exactly where `serviceIds`
   * live, making those services unbookable.
   */
  maxDepth?: number
  /** Never drop these — without a home the client cannot book them at all. */
  uncategorizedServiceIds: number[]
}

export interface ShopCard {
  shopExternalId: string
  /** 8-digit code the shop prints or reads aloud. Display grouped in fours. */
  publicCode: string
  shopName: string
  /**
   * The salon's own blurb, for under the name. Free text of unbounded length
   * typed by the master — clamp it on render rather than assuming a tagline.
   * Plain text, emoji common, and NOT localized: it is whatever language the
   * master wrote in, so it never goes through i18n. Blank is normalised to null
   * server-side, so a null check is the whole emptiness test.
   */
  description: string | null
  categoryName: string | null
  location: ShopLocation | null
  phoneNumber: string | null
  telegram: string | null
  instagram: string | null
  websiteLink: string | null
  /** false → render the "booking unavailable" state, NOT an error. */
  onlineBookingEnabled: boolean
  /** true → a booking becomes a request the master must approve. */
  requireConfirmation: boolean
  services: ShopService[]
}

/* ── Availability ────────────────────────────────────────────────────── */

interface AvailabilitySearchBase {
  /** Shop UUID (from startParam) or the 8-digit public code — either resolves. */
  shopRef: string
  year: number
  month: number
}

/**
 * Exactly one of `serviceVariantIds` and `rescheduleAppointmentId` — a union
 * rather than two optional fields, so "exactly one" is checked at compile time
 * instead of coming back as a 400 `CLNB_1_4`. The `never` arms are what make
 * passing both a type error rather than a silent extra key.
 *
 * Rescheduling names the *appointment*, not its variants, and not a reservation
 * id. Naming a reservation would let a client blank arbitrary slots out of the
 * answer and read a shop's whole book back by diffing; an appointment id can be
 * checked against the caller first. The duration then comes from that
 * appointment's frozen contract snapshot rather than the live catalog, which is
 * what keeps the search agreeing with the validator after a shop re-times a
 * service. Sending variant ids on that path is ignored server-side — hence the
 * union, which stops us sending a field that looks meaningful and is not.
 */
export type AvailabilitySearchRequest =
  | (AvailabilitySearchBase & {
      serviceVariantIds: number[]
      rescheduleAppointmentId?: never
    })
  | (AvailabilitySearchBase & {
      rescheduleAppointmentId: number
      serviceVariantIds?: never
    })

export interface SlotWire {
  date: WireDate
  startTime: WireTime
  endTime: WireTime
  available: boolean
  durationMinutes: number
  formattedTime: string
  /** Booking this one leaves no unsellable sliver in the shop's day. */
  recommended: boolean
}

export interface DailyAvailabilityWire {
  date: WireDate
  isShopClosed: boolean
  totalSlotsAvailable: number
  smartSlotsAvailable: number
  slots: SlotWire[]
  /**
   * A subset of `slots`. Deliberately NOT parsed into the domain type: every
   * entry of `slots` already carries `recommended`, so filtering in place keeps
   * one list instead of two that could drift apart.
   */
  smartSlots?: SlotWire[]
}

export interface AvailabilityResponseWire {
  year: number
  month: number
  totalAvailableDays: number
  totalSlots: number
  dailyAvailability: DailyAvailabilityWire[]
}

export interface Slot {
  date: CalendarDate
  startTime: TimeOfDay
  endTime: TimeOfDay
  available: boolean
  durationMinutes: number
  /** Backend-rendered "14:00 - 14:30". Safe to display directly. */
  formattedTime: string
  /**
   * Booking this leaves no unsellable gap in the shop's day. A ranking hint,
   * never a restriction — a slot without it is still perfectly bookable.
   */
  recommended: boolean
}

export interface DailyAvailability {
  date: CalendarDate
  isShopClosed: boolean
  totalSlotsAvailable: number
  smartSlotsAvailable: number
  slots: Slot[]
}

export interface AvailabilityMonth {
  year: number
  month: number
  totalAvailableDays: number
  totalSlots: number
  days: DailyAvailability[]
}

/* ── Appointments ────────────────────────────────────────────────────── */

/**
 * The full backend enum, serialized raw. The upcoming list can return PENDING,
 * SCHEDULED, CONFIRMED and IN_PROGRESS; history returns COMPLETED, CANCELLED,
 * NO_SHOW and RESCHEDULED. Merchant-created bookings — which this client sees,
 * matched by verified phone — default to SCHEDULED, so it is not optional.
 */
export type AppointmentStatus =
  | 'PENDING'
  | 'SCHEDULED'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW'
  | 'RESCHEDULED'

export interface BookRequest {
  /** Shop UUID or 8-digit public code. NOT `shopExternalId` — see the note above. */
  shopRef: string
  serviceVariantIds: number[]
  /** ISO "YYYY-MM-DD". */
  appointmentDate: string
  /** ISO "HH:mm:ss". */
  startTime: string
  notes?: string | null
}

export interface AppointmentServiceLine {
  /**
   * Points at the shop's live catalog entry, while the name/price/duration
   * beside it are a frozen snapshot from booking time — so the two can disagree
   * if the shop has edited the service since. Required to search slots when
   * rescheduling.
   */
  variantId: number
  variantName: string
  price: number
  durationMinutes: number
}

export interface ClientAppointmentWire {
  appointmentId: number
  confirmationCode: string
  status: AppointmentStatus
  shopExternalId: string
  /** Same shop, 8-digit form — equally valid as a shopRef, and the one to show. */
  shopPublicCode: string
  shopName: string
  appointmentDate: WireDate
  startTime: WireTime
  endTime: WireTime
  totalDurationMinutes: number
  totalPrice: number
  services: AppointmentServiceLine[]
  notes: string | null
  cancellationReason: string | null
  canCancel: boolean
  canReschedule: boolean
  /** Moves left on this booking, and the shop's cap. Clamped at zero. */
  reschedulesRemaining: number
  maxReschedules: number
  /** `"YYYY-MM-DDTHH:mm:ss"` in the salon's zone, or null when not deadline-governed. */
  cancelDeadline: string | null
  rescheduleDeadline: string | null
  /** IANA id naming the zone every date on this record belongs to. */
  timezone: string
  /** `"YYYY-MM-DDTHH:mm:ss"`, server local time — display only, not for math. */
  createdAt: string
  updatedAt: string
}

export interface ClientAppointment {
  appointmentId: number
  confirmationCode: string
  status: AppointmentStatus
  /** Stable UUID. Pass straight as `shopRef` to re-open the shop. */
  shopExternalId: string
  /** Same shop, 8-digit form — the one to display or share. */
  shopPublicCode: string
  shopName: string
  date: CalendarDate
  startTime: TimeOfDay
  endTime: TimeOfDay
  totalDurationMinutes: number
  totalPrice: number
  services: AppointmentServiceLine[]
  notes: string | null
  cancellationReason: string | null
  /** Computed server-side from the shop's policy. Drive buttons off these. */
  canCancel: boolean
  canReschedule: boolean
  /**
   * Why a flag is false, which the flag alone cannot say. `reschedulesRemaining`
   * at zero means the cap closed it; a deadline in the past means the clock did.
   */
  reschedulesRemaining: number
  maxReschedules: number
  /** null = not deadline-governed (a PENDING request, or a finished booking). */
  cancelDeadline: LocalDateTime | null
  rescheduleDeadline: LocalDateTime | null
  /** The salon's zone. Every date and time on this record is its wall clock. */
  timezone: string
  /**
   * When it was booked, and when anything last changed. Equal means untouched
   * — that equality is the only "was modified" signal the API has.
   */
  createdAt: LocalDateTime | null
  updatedAt: LocalDateTime | null
}

export type AppointmentScope = 'upcoming' | 'history'

/** Spring Page envelope. */
export interface Page<T> {
  content: T[]
  number: number
  size: number
  totalElements: number
  totalPages: number
  first: boolean
  last: boolean
  numberOfElements: number
  empty: boolean
}

export interface CancelRequest {
  reason?: string | null
}

export interface RescheduleRequest {
  /** ISO "YYYY-MM-DD". */
  newDate: string
  /** ISO "HH:mm:ss". */
  newStartTime: string
}

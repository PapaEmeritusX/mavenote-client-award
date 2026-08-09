# Booking Screen — Design

**Date:** 2026-07-26
**Status:** Approved direction, implementation starting
**Routes:** `/shop/[shopId]` (browse + select) and `/shop/[shopId]/book` (confirm)

---

## 1. What this screen is

The client has arrived from a deep link or from `/join`. They see the shop, pick one or more
services, pick a day, pick a time, and book. This is the app's primary flow — everything
else exists to get here.

Reference: the merchant app's `ServiceSelectorV2.vue` and
`pages/merchant/appointments/quick-create.vue`. This screen is deliberately a **simplified**
version of both, for reasons recorded in §6.

---

## 2. The constraint that shapes the layout

`POST /client/available-slots/search` **requires `serviceVariantIds`**. There is no way to
show real availability before a service is chosen, so the screen is inherently sequential:

```
services → (selection non-empty) → calendar → (day picked) → times → confirm
```

The compensation is generous: one request returns the **whole month including every day's
slots**. So picking a day costs no request and the time list is instant. Only changing month
or changing the selection refetches.

---

## 3. Route split, and why

| Route | Contains | Guard |
|---|---|---|
| `/shop/[shopId]` | shop header, services, calendar, times | auth + onboarding |
| `/shop/[shopId]/book` | summary + confirm | auth + onboarding + **phone verified** |

`resolveClientStage()` already gates only `/shop/:id/book` on `phoneVerified`, and
`isBookingRoute()` already matches exactly that path — this design uses the split that is
already implemented rather than changing it.

The reasoning is the same one the onboarding spec used for its own gate: a client should
never be asked for a phone number before they have seen a service and a price. Browsing is
free; verification happens at the point of commitment.

---

## 4. Layout — one page, sections inline

Everything is in normal page flow. No drawer, no modal, no second surface. The user asked
for the selector to be "enclosed in a visible container but inline with the page — to save
space and not be too nested", and that is the organising rule for the whole screen.

### 4.1 Shop header
Name, category, and `publicCode` rendered grouped in fours (`4821 3907`). Not a card — plain
text at the top, so the services container is the first visible box on the screen.

When `onlineBookingEnabled` is `false`, the header renders the "booking unavailable" state
and nothing below it is shown. Per §7 of the API doc this is a state, not an error.

When `requireConfirmation` is `true`, the header says so up front — a booking will be a
request the salon approves, and the user should know before choosing a time.

### 4.2 Services — the one enclosed container

A single bordered box: `rounded-2xl border border-border bg-surface`. Inside it, flat rows
separated by spacing, **not** by per-row cards or dividers. One box, one level.

**Row anatomy**, mirroring the merchant's row order:

```
[✓]  Стрижка                                    150 000
     Классическая, 45 мин                              ›
```

- Leading slot: a check mark when selected, empty otherwise. Monochrome — `bg-fg` disc with
  a black glyph, matching how `--accent`/`--action` already work.
- Name, then short description beneath in `text-fg-muted`.
- Price and duration on the right. The merchant defers these to its detail card; we show
  them on the row because a client is comparing, not administering.
- Chevron only when the service has more than one variant.

**Single-variant service** — the common case. Tapping the row toggles selection. No
expansion, no navigation.

**Multi-variant service.** Tapping expands the row **in place** to list its variants; tapping
a variant selects it and collapses the row. This replaces the merchant's drawer→floating-card
swap, which is the single biggest source of the nesting the user objected to.

**Footer, inside the same container:** running total — count, summed duration, summed price.
The merchant puts this in a separate `TotalSummary` component further down the page; keeping
it in the box means the whole decision stays in one enclosed area.

**Empty state:** if `services` is empty, the box says so rather than rendering an empty
frame.

### 4.3 Calendar

`v-calendar` (already installed and registered in `plugins/v-calendar.client.ts`), single
month, with the day cell fully custom via the `#day-content` slot — the same approach the
merchant uses, because the default dot/highlight styling does not survive a monochrome theme.

- **Unavailable days** — past, `isShopClosed`, or simply absent from the response (the API
  clamps to the shop's advance-booking window and omits days beyond it). Rendered at
  `opacity-30` with a strikethrough label, copying the merchant's treatment exactly.
- **Availability indication** — three small dots under the number for morning / day /
  evening, bucketed by slot start hour (`<12`, `12–18`, `≥18`), same as the merchant. The
  merchant colours them green and grey; this app has one chromatic token reserved for
  danger, so ours are `bg-fg` when the period has slots and `bg-fg-subtle` when it does not.
  Information density is preserved without introducing colour.
- **Month navigation** — `@did-move` refetches availability for the newly visible month.
  Guarded so it does not fire on mount.
- **Bounds** — `min-date` today. No hardcoded max: the server already clamps the window, so
  days it does not return are disabled by the rule above. This avoids the merchant's
  arbitrary "+6 months" constant drifting out of sync with backend policy.

### 4.4 Time slots

Appears once a day is selected, below the calendar on the same screen — no sheet. Three
labelled groups (morning / day / evening), each a `grid grid-cols-4 gap-2` of pill buttons
showing `HH:mm`. Straight from the merchant, which already had the right shape.

Slots are already in memory from the month fetch.

### 4.5 Continue

Enabled once a slot is chosen. Navigates to `/shop/[shopId]/book`.

---

## 5. State

Selection must survive the hop to `/book`. It lives in its own `stores/booking.ts` —
memory-only like every other user-scoped store, per the project's standing rule.

Kept out of `stores/client.ts` deliberately: that store holds identity and the shop cache,
which are long-lived, whereas this is scratch state for one flow that must be discarded
aggressively. `clearClientData()` calls `reset()` on it, so a logout or re-login still wipes
it.

```ts
shopRef: string | null
selectedVariantIds: number[]
selectedDate: CalendarDate | null
selectedSlot: Slot | null
```

Two discards are correctness, not tidiness:

- **`bindToShop(ref)` resets on a shop change.** Otherwise a client who picks services at
  salon A and then follows a link to salon B carries A's variant ids into B's booking, where
  they either 404 or resolve to unrelated services.
- **Changing the selection clears the chosen day and time.** Slots come back already sized
  for the *combined* duration of the selection, so a time picked for a 45-minute booking is
  wrong once the booking becomes 75 minutes — it may now overlap the next appointment.
  Re-picking is the only correct behaviour.

---

## 6. Deliberately dropped from the merchant version

Each of these exists in `ServiceSelectorV2.vue` and is **not** carried over:

| Dropped | Why |
|---|---|
| Drawer ↔ floating detail card swap | Two DOM surfaces cross-fading is the "too nested" the user named. Inline expansion replaces it. |
| Recursive `CategoryAccordionItem` | The client API returns a flat `services[]`. There are no categories to nest. |
| Option-set dropdown resolution engine | The client API returns `variants[]` directly. There is nothing to resolve. |
| Inactive-service rows, badges, activation CTA | `ClientShopInfoService` exposes only active services with enabled variants. Client-side filtering would be dead code. |
| Multi-add of the same variant with `(3)` counters | A client books one appointment, not a walk-in ticket. |
| `SchedulerView` "Расширенная" toggle | Merchant-only tool. |
| Dynamic height choreography (`accordionMaxHeight`, etc.) | Plumbing for the drawer swap. Unnecessary for a static inline block. |

---

## 7. Testing

Pure logic gets unit tests; the screen itself does not, consistent with the rest of the
project:

- `lib/booking.ts` — `totalPrice`, `totalDuration`, `bucketSlotsByPeriod`, `isDayBookable`.
- The period bucketing is the piece most likely to be wrong at boundaries (exactly 12:00,
  exactly 18:00) and is tested at them.
- Formatting of price and duration.

---

## 8. Open

- **Copy is placeholder-grade.** All strings go through `i18n/locales/*.json` in all three
  files, but the wording is a first pass.
- **Not verified on device.** Same standing caveat as the rest of the app.

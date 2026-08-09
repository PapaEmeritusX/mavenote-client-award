# Client Mini-App — Booking API (frontend integration guide)

Scope: **login → setup → pick services → pick time → book**, plus viewing, cancelling and
rescheduling your own appointments (§10) and the in-app notification feed that tells the user when
the shop changed something (§12).

The merchant-side counterpart — settings, share link/QR, the approval queue and the blacklist —
lives in the **merchant** frontend repo (`kapitel`) at `docs/merchant-booking-api.md`.

Everything below is verified against the implementation on branch `client-self-booking`.

---

## 1. Conventions

**Base path:** all client endpoints live under `/api/v0/client/**` (login is under `/api/v0/auth`).

**Auth:** every endpoint except login requires
```
Authorization: Bearer <token>
```
The token comes from the client login (§3). Authorization is by **entity ownership**, not roles —
each endpoint resolves the caller's own `Client` / verified phone, so you can only ever read or
mutate your own data.

**Response envelope:** the client surface returns **raw JSON — no wrapper**. (The older merchant
endpoints wrap things in a `DriftResponse`; the client endpoints deliberately do not.)

**Error shape:** on failure you get the HTTP status plus this body:
```json
{ "code": "CLNB_2_1", "status": "FORBIDDEN", "message": "Сначала подтвердите номер телефона.", "errors": null }
```
Branch on `code` (stable), not on `message` (localized, RU by default). Full list in §13.

### ⚠️ Date/time wire format is NOT uniform (read this)

The app's ObjectMapper leaves `WRITE_DATES_AS_TIMESTAMPS` enabled, so date fields serialize as
**arrays** unless the DTO explicitly opts into strings. Concretely:

| Response | `date` / times look like | Notes |
|---|---|---|
| **Availability** (`/available-slots/search`) | `"date": [2026,7,25]`, `"startTime": [14,0]`, `"endTime": [14,30]` | `[year, month, day]` and `[hour, minute]`. Also ships `formattedTime: "14:00 - 14:30"` for display. |
| **Appointment** (`ClientAppointmentDto`) | `"appointmentDate": "2026-07-25"`, `"startTime": "14:00:00"` | ISO-8601 strings. |

**Requests** are the easy direction — always send ISO strings: `"2026-07-25"`, `"14:00:00"`.

> This inconsistency is inherited from the existing merchant endpoints (which already parse the
> array form). It can be normalized to ISO everywhere, but that is a breaking change for the
> merchant frontend — flagged, not silently changed.

---

## 2. The flow

```
deep link  t.me/<client_bot>/app?startapp=shop_<shopRef>     (or  app.mavenote.com/<shopRef>)
   │
   ├─► 1. POST /api/v0/auth/client-login        → token + startParam
   ├─► 2. GET  /api/v0/client/me                → onboardingComplete? phoneVerified?
   ├─► 3. POST /api/v0/client/onboarding/profile   (if !onboardingComplete)
   ├─► 4. POST /api/v0/client/phone/verify         (if !phoneVerified — required to book)
   ├─► 5. GET  /api/v0/client/shops/{shopRef}             → services + variants
   │        └── optional: /categories/tree                → the same catalog, grouped
   ├─► 6. POST /api/v0/client/available-slots/search      → bookable slots
   └─► 7. POST /api/v0/client/appointments/book           → CONFIRMED or PENDING
```

### Referencing a shop — two interchangeable forms

Everywhere the API asks for a **`shopRef`**, you may pass either:

| Form | Looks like | Where it comes from |
|---|---|---|
| **Public code** | `4821 3907` | the shared links (`startapp=shop_48213907`, `app.mavenote.com/48213907`), a printed card, said aloud |
| **UUID** (`externalId`) | `11111111-1111-1111-1111-111111111111` | older links; still accepted |

Both resolve to the same shop. The public code is **8 digits** — no letters, so nothing to spell out
and no case to get wrong; on mobile it's a numeric keypad. Any spacing or punctuation the user types
is ignored (`4821 3907`, `4821-3907`, `48213907` are the same code), and a code never starts with
`0`, so a dropped leading zero can't silently change it. Display it grouped in fours.

A bad reference returns the same `404 CLNB_1_1` as a deactivated shop, so probing reveals nothing.

### Where the master gets the link (merchant side)

`GET /api/v0/merchant/booking-link?serviceShopId={uuid}&qrSize=512` → everything to share:

```json
{
  "bookingLink": "https://t.me/PatientNotifierBot/app?startapp=shop_72086687",
  "webBookingLink": "https://app.mavenote.com/72086687",
  "publicCode": "72086687",
  "publicCodeFormatted": "7208 6687",
  "qrCodeDataUri": "data:image/png;base64,iVBORw0KGgo..."
}
```

The QR is inlined as a data URI so it renders straight into an `<img>` — a plain URL wouldn't
carry the `Authorization` header. For a downloadable/printable file use
`GET /api/v0/merchant/booking-link/qr?serviceShopId={uuid}&size=512`, which returns `image/png`
as an attachment (size clamped to 128–1024).

---

## 3. Login

`POST /api/v0/auth/client-login`

> **`initData` is a request parameter, not a JSON body.** Send it as a query string or
> `application/x-www-form-urlencoded`.

```
POST /api/v0/auth/client-login?initData=<raw Telegram WebApp initData>
```

**200**
```json
{
  "token": "eyJhbGci...",
  "phoneVerified": false,
  "language": "ru",
  "firstName": "Ali",
  "startParam": "shop_72086687"
}
```

- `startParam` is the **HMAC-verified** deep-link payload — trust this over anything you read
  client-side. Strip the `shop_` prefix and pass the rest straight through as `shopRef`. Do **not**
  assume it is a UUID: new links carry the 8-digit public code, older ones the UUID, and every
  `{shopRef}` endpoint accepts either.
- `401 "Invalid Telegram data."` — missing/expired/forged `initData`.
- Signature is validated against the **client** bot token, so master-bot `initData` will not work here.

---

## 4. State — `GET /api/v0/client/me`

Call right after login to decide what to show.

**200**
```json
{
  "clientGlobalId": "9f1c...",
  "firstName": "Ali",
  "lastName": null,
  "phoneNumber": "998901234567",
  "phoneVerified": true,
  "language": "ru",
  "termsAccepted": true,
  "onboardingComplete": true
}
```

| Field | Use it for |
|---|---|
| `onboardingComplete` | `false` → show the setup wizard (§5). It means `termsAccepted && firstName` present. |
| `phoneVerified` | `false` → booking will be rejected; run phone verification (§6). |
| `firstName` / `lastName` | Prefill the wizard. Auto-seeded from the Telegram profile, so often a nickname. |

---

## 5. Setup wizard — `POST /api/v0/client/onboarding/profile`

**Why it matters:** the name stored here is **what the master sees**. A booking creates/matches the
merchant's address-book contact from it, so a Telegram username is not sufficient.

```json
{ "firstName": "Ali", "lastName": "Valiyev", "termsAccepted": true }
```

- `firstName` — **required**, ≤100 chars.
- `lastName` — optional, ≤100 chars (blank is stored as `null`).
- `termsAccepted` — send `true` when the user ticks terms **and** privacy. Both documents are
  logged server-side, each with the version that was published at the time.

**200** → the same `ClientMeDto` as §4 (with updated flags).
**400** → `firstName` missing or too long.

Acceptance is **one-way**: calling again without `termsAccepted` will not revoke it, so you can
reuse this endpoint as "edit my name" later. Keep sending `termsAccepted: true` on those later
saves — the server records at most one acceptance per published version, so this costs nothing and
means a re-accept after a policy update is captured.

> **Booking requires acceptance.** `POST /client/appointments/book` rejects an unaccepted client
> with `403 CLNB_3_4`, so the wizard must complete before the booking screen is reachable. Gating on
> `onboardingComplete` from `GET /client/me` is enough to never hit it.

---

## 6. Phone verification — `POST /api/v0/client/phone/verify`

**Required before booking** (`PHONE_NOT_VERIFIED` otherwise).

Call Telegram WebApp `requestContact()`, then post the **raw signed payload string** it returns:

```json
{ "contactPayload": "contact=%7B%22phone_number%22...%7D&auth_date=1753000000&hash=abc123..." }
```

**200** → `ClientMeDto` (with `phoneVerified: true`).
**400 `CLNB_2_2`** → bad signature, stale payload (>1h), or the contact isn't the caller's own.

*Fallback:* send the user to the bot chat (`t.me/<client_bot>?start=verify_phone`) to share the
contact there, then poll `GET /client/me` until `phoneVerified` flips.

---

## 7. Shop card + services — `GET /api/v0/client/shops/{shopRef}`

**200**
```json
{
  "shopExternalId": "1111...", "publicCode": "48213907",
  "shopName": "Barber One",
  "description": "Мужские и женские причёски. Скидка для студентов.",
  "categoryName": "Барбершоп",
  "location": { "latitude": "41.31", "longitude": "69.24", "streetAddress": "…", "city": "Tashkent" },
  "phoneNumber": "998...", "telegram": "…", "instagram": "…", "websiteLink": null,
  "onlineBookingEnabled": true,
  "requireConfirmation": false,
  "services": [
    {
      "serviceId": 5,
      "serviceName": "Стрижка",
      "shortDescription": "…",
      "optionSets": [
        {
          "optionSetId": 14, "name": "Длина", "description": null,
          "isRequired": true, "displayOrder": 0,
          "options": [
            { "optionId": 68, "name": "Короткая", "description": null, "displayOrder": 0 },
            { "optionId": 69, "name": "Средняя",  "description": null, "displayOrder": 1 }
          ]
        },
        {
          "optionSetId": 18, "name": "Мастер", "description": null,
          "isRequired": true, "displayOrder": 1,
          "options": [
            { "optionId": 72, "name": "Стилист", "description": null, "displayOrder": 0 },
            { "optionId": 73, "name": "Топ-мастер", "description": null, "displayOrder": 1 }
          ]
        }
      ],
      "variants": [
        { "variantId": 44, "variantName": "Короткая · Стилист",    "price": 150000, "durationMinutes": 45, "selectedOptionIds": [68, 72] },
        { "variantId": 45, "variantName": "Короткая · Топ-мастер", "price": 220000, "durationMinutes": 45, "selectedOptionIds": [68, 73] },
        { "variantId": 47, "variantName": "Средняя · Стилист",     "price": 170000, "durationMinutes": 60, "selectedOptionIds": [69, 72] }
      ]
    }
  ]
}
```

- Served **even when booking is disabled** — render the "booking unavailable" state from
  `onlineBookingEnabled: false` rather than treating it as an error.
- `description` is the salon's own blurb, for under the name on the shop card. **Nullable** — most
  salons have not written one, and blank is normalised to `null` server-side, so a bare null check is
  enough to skip the block. It is **free text of unbounded length** typed by the master (`text` in
  the DB, no cap), so clamp/truncate on render rather than assuming a tagline. Plain text, no
  markup — emoji are common. Not localized: whatever language the master wrote in is what you get,
  so do not run it through i18n or expect it to follow the client's locale.
- `requireConfirmation: true` → a booking becomes a **request** the master must approve; tell the
  user so up front.
- `durationMinutes` is the bookable duration **including buffer** (what a slot really consumes).
- The user picks one or more `variantId`s — that list drives both slot search and booking.
- **404 `CLNB_1_1`** — shop not found or inactive.

### Building the dropdowns — `optionSets` × `variants`

A service is configured as a set of choices, and the master's variants are the **pre-generated
combinations** of those choices. `optionSets` are your dropdowns, `options` their entries, and
`selectedOptionIds` is the combination each variant stands for. So the picker is a lookup, not a
calculation:

```js
// user picked { 14: 68, 18: 73 }  →  optionSetId : optionId
const chosen  = Object.values(selection)
const variant = service.variants.find(v =>
  v.selectedOptionIds.length === chosen.length &&
  chosen.every(id => v.selectedOptionIds.includes(id)))
// variant.variantId → slot search + booking;  variant.price / durationMinutes → display
```

Rules that make this safe:

- **Never compute a price or duration yourself.** They live on the variant, already resolved. The
  per-option modifiers the master configures are deliberately *not* exposed — the generated variant
  is the single source of truth for what the client will pay and how long the slot is.
- **A combination may not exist.** The master can disable individual variants, so a valid-looking
  selection can match nothing (in the sample above, "Средняя · Топ-мастер" is absent). Handle the
  no-match case — grey out the option or show "unavailable" — instead of assuming a full grid.
- **`optionSets` is often empty.** A simple service has no choices and exactly one variant: skip the
  dropdowns and use `variants[0]`. This is the common case — build for it first.
- **Order is given.** `displayOrder` is already applied to both sets and options; keep it.
- `isRequired` tells you whether a set may be left unselected. In practice masters make them
  required, so treat "nothing selected" as an incomplete form.
- `description` on a set or option is optional helper text and is usually `null`.

Only bookable variants appear here (active service, enabled variant), so anything you can select is
something the client can actually book.

> ⚠️ **`categoryName` here is the *salon's* business type** ("Барбершоп", "Ногтевая студия"), not a
> service category. The two live in different tables. Service categories come from §7a.

### 7a. Category tree — `GET /api/v0/client/shops/{shopRef}/categories/tree`

`services[]` above is a **flat** list. For a shop with sixty services that is a long scroll, so this
endpoint gives you the same catalog arranged as the master organized it — the client-facing mirror of
the merchant tree endpoint, same DTO shape.

**200**
```json
{
  "categories": [
    {
      "id": 10, "name": "Стрижки", "iconUrl": null, "displayOrder": 0,
      "isActive": true, "isLeaf": false, "depthLevel": 0,
      "servicesCount": 0, "serviceIds": null,
      "children": [
        {
          "id": 11, "name": "Мужские", "iconUrl": null, "displayOrder": 0,
          "isActive": true, "isLeaf": true, "depthLevel": 1,
          "servicesCount": 2, "serviceIds": [5, 8],
          "children": []
        }
      ]
    }
  ],
  "maxCategoryLevels": 4,
  "maxDepth": 3,
  "uncategorizedServiceIds": [21, 22]
}
```

| Field | Use it for |
|---|---|
| `serviceIds` | **Only populated on leaves** (`isLeaf: true`); `null` on branch nodes. These are the same `serviceId` values §7 returns — join the two client-side, don't refetch |
| `servicesCount` | Leaf count, for "Мужские · 2" |
| `displayOrder` | Already applied to the ordering; keep it if you re-sort |
| `iconUrl` | Optional category icon; frequently `null` |
| `depthLevel` | 0-based index of this node's level. The deepest possible node has `depthLevel === maxCategoryLevels - 1` |
| `maxCategoryLevels` | **Count** of category levels the platform allows (4). Services render one level *below* a leaf, so a full path is up to 5 rendered levels |
| ~~`maxDepth`~~ | **Deprecated, will be removed.** 0-based index (3), one less than `maxCategoryLevels`. See the note below |
| `uncategorizedServiceIds` | Services the master never filed. **Do not drop them** — render an "Другое" / "Boshqa" section, or the client simply cannot book them |

> ⚠️ **`maxDepth` is deprecated — use `maxCategoryLevels`.** `maxDepth` ships the 0-based *index*
> (`3`) while its name reads like a level *count*. Anything doing `depth < maxDepth`, or rendering
> `maxDepth` levels, shows only 3 category levels and silently drops the 4th — which is exactly where
> `serviceIds` live, making those services unreachable. Both fields are sent today, so nothing breaks
> until `maxDepth` is removed (once this app and `kapitel` have both migrated).
>
> This app currently declares `maxDepth` in `app/types/api/client.ts` but never reads it —
> `serviceTree.ts` recurses on `children` and treats `depthLevel` as display data, which is the
> correct approach. Swap the type field over and there is nothing else to change.

**How it differs from the master's own tree** — same shape, narrower contents:

- Only what is **bookable**: active categories, active services with at least one enabled variant.
- **Branches with nothing bookable are pruned**, at any depth. A category the master can see and fill
  is a dead end for a client, so it is not sent. A parent survives if any descendant sells something.
- Consequence: `isActive` is always `true` here, and `categories` can come back **empty** for a shop
  whose services are all uncategorized. That's not an error — fall back to the flat list from §7.

> **"The master built 4 levels but the client shows 2."** Expected, and almost never a bug. The tree
> is **ragged** — each branch ends wherever its leaf is, and different branches end at different
> levels. A deep branch is sent only if its deepest leaf actually sells something; one whose leaf has
> no active service with an enabled variant is pruned along with every ancestor that has no other
> selling descendant. Before reporting this, check the deepest category: it almost always has zero
> bookable services. Never assume a uniform depth — recurse until `children` is empty.

**Suggested use.** Fetch §7 for the shop card and the service data; fetch this only if you render a
browse-by-category screen. Category → services → variants → slot search is the same flow as before;
the tree only changes how the user reaches the `variantId`s.

- **404 `CLNB_1_1`** — shop not found or inactive (same as §7).

---

## 8. Available slots — `POST /api/v0/client/available-slots/search`

```jsonc
// NEW booking — size the slots from the catalog
{ "shopRef": "72086687", "year": 2026, "month": 7, "serviceVariantIds": [11, 12] }

// RESCHEDULING an existing booking — size them from the appointment
{ "shopRef": "72086687", "year": 2026, "month": 7, "rescheduleAppointmentId": 1234 }
```

Send **exactly one** of `serviceVariantIds` and `rescheduleAppointmentId`; neither (or an empty
variant list) is `400 CLNB_1_4`.

`serviceVariantIds` is a **bag, not a set** — see §9. Repeating an id here is what makes the
returned slots long enough for the repeat: `[11, 11]` sizes them for two of variant 11.

With `rescheduleAppointmentId` the appointment's **own reservation is excluded** from the answer,
and the slot duration comes from that appointment's frozen contract snapshot rather than the live
catalog. `serviceVariantIds` is ignored on that path — do not send both.

The response is a month of days. **Each day carries the same slots twice**, and that is the point:

```json
{
  "year": 2026, "month": 7,
  "totalAvailableDays": 18, "totalSlots": 214, "totalSmartSlots": 61,
  "dailyAvailability": [
    {
      "date": [2026, 7, 26],
      "isShopClosed": false,
      "totalSlotsAvailable": 5,
      "smartSlotsAvailable": 3,
      "slots":      [ { "startTime": [9,0],  "endTime": [10,0], "durationMinutes": 60, "available": true, "recommended": true  }, … ],
      "smartSlots": [ { "startTime": [9,0],  "endTime": [10,0], "durationMinutes": 60, "available": true, "recommended": true  }, … ]
    }
  ]
}
```

| Field | Use it for |
|---|---|
| `smartSlots` | **What you show first.** The times that fill the shop's day cleanly |
| `slots` | The complete list — "all times" behind a toggle |
| `recommended` | The same flag on each entry of `slots`, so you can highlight in place instead of keeping two lists |
| `smartSlotsAvailable` / `totalSlotsAvailable` | Day-level counts, for the calendar's day cells |
| `totalSmartSlots` / `totalSlots` | Month-level counts |

**What makes a slot "smart":** booking it leaves no unsellable sliver. Take a free 09:00–11:00 window
and a 60-minute service, offered every 15 minutes. Booking at 09:15 strands 15 minutes in front of it
that no service at this shop fits into — that time is simply lost. Booking at 09:00, 09:30 or 10:00
leaves either nothing or a window someone else can still book. So those three are `recommended`, and
09:15 / 09:45 are not. The yardstick is the shop's own shortest bookable service.

Two guarantees you can rely on:

- **`smartSlots` is always a subset of `slots`** — never show a suggestion the client can't book.
- **Nothing is hidden.** A slot that isn't recommended is still perfectly bookable; the flag is a
  ranking hint, not a restriction. Suggest first, and let the client open the full list.

If a shop has no bookable services configured, `smartSlots` comes back empty while `slots` is
populated — fall back to the full list rather than showing an empty screen.

The grid itself (15 minutes, 30 minutes …) is the shop's `slotStepMinutes` setting, so don't assume
quarter-hours. Days beyond the shop's booking horizon come back with empty slot lists.

### Implementing the two-list picker

The response is shaped so the time picker needs no logic of its own — pick a list and render it.

```js
const day = res.dailyAvailability.find(d => sameDate(d.date, selectedDate))

// Default view: the suggestions. Fall back to everything when there are none.
const hasSuggestions = day.smartSlots.length > 0
const visible = showAllTimes || !hasSuggestions ? day.slots : day.smartSlots
```

Recommended shape of the screen:

1. **Suggested times first.** Render `smartSlots` as the primary row of chips. Do not label them with
   anything that implies the others are unavailable — "Рекомендуем" / "Tavsiya etamiz" reads right;
   "Только эти" does not.
2. **"Show all times"** toggle underneath, revealing `slots`. Keep the suggested ones visually marked
   in that expanded list too — that is what the per-slot `recommended` flag is for, so you never have
   to diff the two arrays.
3. **Day cells** in the month calendar: drive availability styling from `totalSlotsAvailable` (a day
   with only non-suggested times is still bookable), and optionally show a subtler accent when
   `smartSlotsAvailable > 0`.
4. **Never filter the list yourself.** The server already applied the shop's booking horizon and lead
   time; a day beyond the horizon arrives with empty arrays.

### Edge cases you must handle

| Situation | What arrives | What to do |
|---|---|---|
| Shop has no bookable services configured | `slots` populated, `smartSlots` empty | Show `slots` — never an empty screen |
| Every open time is a suggestion | `smartSlots.length === slots.length` | Hide the "show all times" toggle; it would do nothing |
| Day is closed | `isShopClosed: true`, both arrays empty | Render as closed, not as "fully booked" |
| Day beyond the booking horizon | both arrays empty, `isShopClosed: false` | Render as unavailable; the horizon is `maxAdvanceBookingDays` |
| Slot taken between search and booking | `409` on book (§9) | Re-run the search and re-render; do not retry blindly |

### Why it matters (worth one sentence of copy)

Suggested times are the ones that fit the shop's day without leaving unsellable gaps. Leading with
them measurably reduces the fragmentation that costs the master revenue — and because nothing is
hidden, a client with a hard constraint still gets every option in one tap. If you drop the
suggestions and render `slots` flat, the feature is inert: the data is still correct, but the
behaviour it exists to produce is gone.

---

## 9. Book — `POST /api/v0/client/appointments/book`

```json
{
  "shopRef": "48213907",
  "serviceVariantIds": [12, 15],
  "appointmentDate": "2026-07-25",
  "startTime": "14:00:00",
  "notes": "optional, ≤500 chars"
}
```

**201**
```json
{
  "appointmentId": 987, "confirmationCode": "A1B2C3D4",
  "status": "CONFIRMED",
  "shopExternalId": "1111...", "shopPublicCode": "72086687", "shopName": "Barber One",
  "appointmentDate": "2026-07-25", "startTime": "14:00:00", "endTime": "14:45:00",
  "totalDurationMinutes": 45, "totalPrice": 150000,
  "services": [ { "variantId": 12, "variantName": "Классическая", "price": 150000, "durationMinutes": 45 } ],
  "notes": null, "cancellationReason": null,
  "canCancel": true, "canReschedule": true,
  "reschedulesRemaining": 2, "maxReschedules": 2,
  "cancelDeadline": "2026-07-24T14:00:00", "rescheduleDeadline": "2026-07-24T14:00:00",
  "timezone": "Asia/Tashkent",
  "createdAt": "2026-07-20T09:15:42", "updatedAt": "2026-07-20T09:15:42"
}
```

**`serviceVariantIds` is a bag, not a set.** An id repeated *n* times books that variant *n* times:
the server writes one `AppointmentServiceContract` per entry and sums them, so `[12, 12]` is a
45-minute service booked twice — 90 minutes, double the price, two lines in `services[]`. Order is
the display order.

One variant may appear at most **10 times**; more is `400 CLNB_1_5`. The cap is per *variant*, not
per service and not per request, so ten of variant 12 alongside ten of variant 15 is fine. Different
variants of one service have always been independent entries; this only adds the repeat of an
identical one.

> ⚠️ Repeats used to be rejected as `404 APPT_2_1` "selected service variant not found". The catalog
> lookup is an `IN (:ids)` query returning one row per *distinct* id, and the guard compared that
> count against the raw request — so `[12, 12]` failed claiming variant 12 did not exist. Both the
> merchant and the client path resolved variants that way, which is why repeating a service was
> impossible on either. Slot search collapsed duplicates into a set on top of that, so even a
> request that got through would have been sized for a single occurrence.

**`status` is the key branch:**
- `CONFIRMED` — booked outright (auto-confirm shop).
- `PENDING` — the slot is **held**, awaiting the master's approval. Show "awaiting confirmation";
  the master accepts/declines from Telegram or their Mini-App.

`canCancel` / `canReschedule` are computed **server-side** from the shop's deadlines and limits —
drive your buttons off them, don't re-implement the policy.

**Failures** (all documented in §13): `403` booking disabled / phone unverified / blocked · `409`
slot taken or active-booking limit reached · `400` outside working hours, too soon, too far ahead.

---

## 10. My appointments

`GET /api/v0/client/appointments?scope=upcoming&page=0&size=20`

A page of the **same `ClientAppointmentDto`** that §9 returns — book, cancel, reschedule and this
list all speak one shape, so a card component written once works everywhere.

**Full response, verbatim:**

```json
{
  "content": [
    {
      "appointmentId": 987,
      "confirmationCode": "A1B2C3D4",
      "status": "CONFIRMED",
      "shopExternalId": "11111111-1111-1111-1111-111111111111",
      "shopPublicCode": "72086687",
      "shopName": "Barber One",
      "appointmentDate": "2026-07-30",
      "startTime": "14:00:00",
      "endTime": "14:45:00",
      "totalDurationMinutes": 45,
      "totalPrice": 150000,
      "services": [
        {
          "variantId": 12,
          "variantName": "Стрижка: Классическая",
          "price": 150000,
          "durationMinutes": 45
        }
      ],
      "notes": null,
      "cancellationReason": null,
      "canCancel": true,
      "canReschedule": true,
      "reschedulesRemaining": 1,
      "maxReschedules": 2,
      "cancelDeadline": "2026-07-29T14:00:00",
      "rescheduleDeadline": "2026-07-29T14:00:00",
      "timezone": "Asia/Tashkent",
      "createdAt": "2026-07-20T09:15:42",
      "updatedAt": "2026-07-21T11:03:08"
    }
  ],
  "page": {
    "size": 20,
    "number": 0,
    "totalElements": 3,
    "totalPages": 1
  }
}
```

### ⚠️ The page envelope is `{ content, page }` — not the classic Spring shape

The API serializes pages **via `PagedModel`**, so there is **no** `pageable`, `sort`, `first`,
`last`, `numberOfElements` or `empty` at the top level, and `number`/`size`/`totalElements`/
`totalPages` live **inside `page`**, not beside `content`. Every paged client endpoint uses this
envelope, including the notification feed (§12).

```js
const items   = res.content
const hasMore = res.page.number + 1 < res.page.totalPages   // there is no `last` flag
```

Two details that bite:

- **Ordering is not in the response.** It comes from the query (upcoming: soonest first; history:
  latest first) and there is no `sort` object to read it from. Don't re-sort client-side.
- **An empty page reports `totalPages: 1`, not `0`** — and `size: 0`. This is what an unverified
  phone returns:

```json
{ "content": [], "page": { "size": 0, "number": 0, "totalElements": 0, "totalPages": 1 } }
```

  So `totalPages` alone never tells you the list is empty. Branch on `content.length` or
  `page.totalElements`.

**Field reference:**

| Field | Type | Notes |
|---|---|---|
| `appointmentId` | number | The id for cancel/reschedule and for matching feed items |
| `confirmationCode` | string | 8 chars, shown to the user / quoted at the salon |
| `status` | enum | See the status table below |
| `shopExternalId` | uuid | Valid `shopRef` — use for "book again" |
| `shopPublicCode` | string | The 8-digit code; also a valid `shopRef`. Display grouped: `7208 6687` |
| `shopName` | string | Label only — never resolve a shop by name |
| `appointmentDate` | `"YYYY-MM-DD"` | ISO string (unlike availability, which sends arrays) |
| `startTime` / `endTime` | `"HH:mm:ss"` | ISO strings |
| `totalDurationMinutes` | number | Includes buffer |
| `totalPrice` | number | Sum of the active services; UZS, no decimals in practice |
| `services[]` | array | The **active** generation only — after a reschedule or a merchant edit you see the current services, not the history |
| `services[].variantId` | number \| null | The shop's live catalog id — feeds the slot search on reschedule (§11) |
| `services[].variantName` | string | Frozen snapshot, e.g. `"Стрижка: Классическая"`. May differ from the live catalog if the shop renamed it |
| `services[].price` / `.durationMinutes` | number | Snapshot taken at booking time — this is what the client agreed to |
| `notes` | string \| null | What the client typed when booking |
| `cancellationReason` | string \| null | Set on `CANCELLED`; filled with a default when cancelled without one |
| `canCancel` / `canReschedule` | boolean | Server-computed policy — see below |
| `reschedulesRemaining` / `maxReschedules` | number | Moves left on this booking, and the shop's cap. `0` remaining is *why* `canReschedule` is false — see below |
| `cancelDeadline` / `rescheduleDeadline` | `"YYYY-MM-DDTHH:mm:ss"` \| null | When each window closes. `null` = no deadline governs it — see below |
| `timezone` | IANA id | The salon's zone, e.g. `"Asia/Tashkent"`. **Every date/time on this record is that zone's wall clock**, not the viewer's |
| `createdAt` | `"YYYY-MM-DDTHH:mm:ss"` | When the booking was made — "booked on 20 July" |
| `updatedAt` | `"YYYY-MM-DDTHH:mm:ss"` | Last change of any kind (reschedule by either side, status change, merchant edit). **Equal to `createdAt` when nothing has happened since** — that equality is how you tell an untouched booking from a modified one; there is no separate "was modified" flag |

Both timestamps are **server local time, without a zone or offset** — they are not shop-timezone and
not UTC-marked, so don't feed them to a parser that assumes `Z`. They are for display and sorting
("booked 3 days ago"), not for deadline math: every deadline is already resolved server-side into
`canCancel` / `canReschedule`.

**Two scopes — and the split is not purely by status:**

| `scope` | What lands here | Order |
|---|---|---|
| `upcoming` (default) | status is `PENDING`/`SCHEDULED`/`CONFIRMED`/`IN_PROGRESS` **and** the slot has not ended yet | soonest first |
| `history` | status is `COMPLETED`/`CANCELLED`/`NO_SHOW`/`RESCHEDULED` **or** the slot already ended | latest first |

A booking nobody ever marked complete leaves `upcoming` by itself the moment its end time passes,
and appears in `history` still labelled `CONFIRMED`. So **the tab is not the status** — don't
reconstruct the split client-side, just ask for the scope you want to show.

**It is not only self-bookings.** Appointments the master booked for you are matched by your
**verified phone** against the shop's address book, so they appear here too — and can be cancelled
and rescheduled like your own. While the phone is unverified you get an **empty page**, not an
error: verify first (§6), then this list fills in.

### "Book again" — every card is a shop entry point

Each appointment carries both shop references, so re-entering the booking flow at the same salon
needs no lookup and no name matching:

| Field | Use |
|---|---|
| `shopExternalId` | The stable UUID. Pass it straight as `shopRef` to `GET /client/shops/{shopRef}` (§7) |
| `shopPublicCode` | The same shop's 8-digit code — equally valid as `shopRef`, and the form to *display* or share ("Barber One · 7208 6687") |
| `shopName` | Label only. Never resolve a shop by it — names are not unique |

So a "book again" button on a completed appointment is one call: take `shopExternalId`, jump to §7,
and the rest of the flow is unchanged. The user's previous services are on the card too
(`services[].variantId`), so you can pre-select them and go straight to the slot picker.

### Statuses

| `status` | What happened | Client-facing rendering |
|---|---|---|
| `PENDING` | Slot is held, waiting for the master's decision | "Awaiting confirmation" + clock; cancellable, **not** reschedulable |
| `CONFIRMED` | Booked | Normal |
| `SCHEDULED` | Same thing from the client's side (merchant-created rows and older bookings) | **Render identically to `CONFIRMED`** — do not expose the difference |
| `IN_PROGRESS` | The master marked the visit as started | Normal, no actions |
| `COMPLETED` | Done | History |
| `CANCELLED` | Cancelled by either side — `cancellationReason` carries the text | History; show the reason |
| `NO_SHOW` | The master marked a no-show | History |
| `RESCHEDULED` | Legacy; the client flow never produces it | History |

### `canCancel` / `canReschedule` — drive the buttons off these

Both are computed **server-side, in the shop's timezone, at response time**, from that shop's
settings. Never re-implement the rules; for reference, they are:

- **`canCancel`** — `PENDING`: always (an unaccepted request can always be withdrawn).
  `CONFIRMED`/`SCHEDULED`: only before `slotStart − cancellationDeadlineHours`. Anything else: false.
- **`canReschedule`** — `CONFIRMED`/`SCHEDULED` only, before `slotStart − rescheduleDeadlineHours`,
  and only while the appointment is under the shop's per-appointment reschedule cap.

Because they are computed at response time, a screen left open goes stale — the deadline passes
while the user reads. Re-fetch before enabling the buttons, and treat the `409`s in §13 as the real
authority rather than a bug.

### Explaining a disabled button — and showing the deadline

`canReschedule: false` on its own doesn't say why, and "Change" greyed out with no explanation is the
kind of thing that generates support messages. The count and the deadline together close that gap:

| `canReschedule` | Signal | What to tell the user |
|---|---|---|
| `true` | `rescheduleDeadline` in the future | Enabled. Show "Change until 29 July, 14:00", and "1 of 2 changes left" when it's the last one |
| `false` | `reschedulesRemaining: 0` | "You've used all your changes for this booking" — the cap, not the clock |
| `false` | status `PENDING`, deadlines `null` | "Waiting for the salon to confirm" — cancel and rebook instead (§11) |
| `false` | `rescheduleDeadline` in the past | "Changes closed on 29 July at 14:00 — call the salon" |

**Reading the deadlines.** Each is the slot start pulled back by that shop's configured window
(cancellation and reschedule are configured separately, so the two timestamps often differ). They
come from the same arithmetic the server enforces, so a countdown built on them can never disagree
with the flag.

**`null` means the action isn't deadline-governed** — and `canCancel` / `canReschedule` say which
kind of null it is:

- `canCancel: true` + `cancelDeadline: null` → a `PENDING` request. Withdrawable right up to the
  slot; show no countdown.
- `canCancel: false` + `cancelDeadline: null` → a finished or already-cancelled booking. No action.
- `rescheduleDeadline` is **always** `null` on `PENDING`, which can never be moved.

**Timezone.** Deadlines, `appointmentDate` and `startTime` are all the **salon's** wall clock, and
`timezone` names it. For a client in the same zone (the normal case) you can render them as-is; for
one who is travelling, resolve against `timezone` rather than the device clock, or your countdown
will be off by the offset. The server always evaluates in the salon's zone.

`reschedulesRemaining` is clamped at zero: the master can lower the cap below what a client already
used, and that reads as "none left", never as a negative number. Note the shop sets the cap, so
`maxReschedules` differs between salons in the same list — don't hardcode 2.

Both flags are computed at response time, so a screen left open goes stale — but now you can detect
that client-side by watching the deadline pass, instead of only finding out from a `409`.

### There is no single-appointment endpoint

`GET /client/appointments/{id}` **does not exist**. Cancel and reschedule return the updated DTO, so
a detail screen should take its object from the list page (or from the action response) and re-fetch
the list to refresh. Don't design a flow that deep-links straight into a detail view by id alone —
resolve it from the list.

---

## 11. Cancel and reschedule

### Cancel — `POST /api/v0/client/appointments/{id}/cancel`

Body is **optional**:

```json
{ "reason": "Не смогу прийти" }
```

`reason` ≤ 500 chars; omit the body entirely and a default reason is stored. Returns the updated
`ClientAppointmentDto` (`status: "CANCELLED"`).

- A `PENDING` request cancels with **no deadline** — it was never accepted, so there is nothing to be
  late for.
- A `CONFIRMED`/`SCHEDULED` booking honors the shop's cancellation deadline → `409 CLNB_4_2`.
- The master is notified either way; for a still-pending request their approval buttons are
  neutralized automatically.

### Reschedule — `POST /api/v0/client/appointments/{id}/reschedule`

```json
{ "newDate": "2026-07-26", "newStartTime": "15:00:00" }
```

Both fields required. Returns the updated DTO — **check `status` on the response**, because in a
require-confirmation shop a successful reschedule sends the booking back to `PENDING` and the client
has to wait for the master again (and can no longer reschedule until it is accepted).

**A `PENDING` request cannot be rescheduled** → `409 CLNB_4_7`. Offer *cancel + rebook* instead;
that is the intended path, not a workaround.

#### Rescheduling: name the appointment, not its services

`POST /client/available-slots/search` takes `rescheduleAppointmentId` for this path (§8). Send it
instead of `serviceVariantIds`:

```js
const body = { shopRef, year, month, rescheduleAppointmentId: appointment.appointmentId }
```

That does two things a variant-id search cannot:

- **The appointment stops blocking itself.** Its own reservation is excluded, so its current time —
  and every start that overlaps it — comes back genuinely available. Without this a three-hour
  booking could not be moved by an hour: the search called it taken while `reschedule` would have
  accepted it, because the validator has always excluded the appointment's own reservation.
- **Slots are sized from the appointment**, not the catalog. `reschedule` validates against the
  frozen snapshot taken at booking time, so a shop that re-times a service would otherwise have the
  picker offering a 60-minute slot for what the validator still measures as 90.

Two consequences for the client app:

- **Do not hand-inject "small nudges"** on the same day, and do not filter the current slot out
  because it read as taken. The server returns them. Both workarounds now produce duplicates or
  hide real options. *Marking* the current slot so the user can see where they are moving from is
  still worth doing — that is presentation, not correction.
- **`404 APPT_3_1` is now reachable here**: the appointment is not the caller's, or belongs to a
  different shop than `shopRef`. It fails loudly rather than excluding nothing, because a silent
  no-op would surface as "the picker is weird" instead of as a bug.

A reschedule search can no longer fail with `404 APPT_2_1` either — it never touches the live
catalog, so a variant the shop deleted since the booking cannot break it.

#### A fresh booking still needs the variant ids

`serviceVariantIds` remains required when booking rather than rescheduling — the slot grid depends
on which services are selected, and there is no appointment to size them from yet.

#### What is re-checked on the new slot

| Re-checked | Not re-checked |
|---|---|
| Shop blacklist → `403 CLNB_3_1` | Phone verification |
| Advance window / lead time → `400 CLNB_4_4` · `CLNB_4_5` | `onlineBookingEnabled` |
| Working hours → `400 APPT_3_6` | The active-booking cap |
| Slot conflicts → `409 APPT_3_5` | |

A shop that has since **switched online booking off** can still be rescheduled at — deliberate: the
appointment already exists, and the client keeps agency over it. Same reason phone verification is
not re-tested; it was proven when the booking was made.

`404` on either endpoint means *not found* **or** *not yours* — deliberately indistinguishable, so
don't write copy that promises the appointment exists.

---

## 12. Knowing something changed — the notification feed

**The Mini-App is never pushed to.** There is no websocket and no server-sent event; when the master
accepts, declines, cancels or moves a booking, the client learns about it in two independent places:

1. **A Telegram message** from the client bot — arrives even when the Mini-App is closed. This is the
   real-time channel and you do not implement it.
2. **The in-app feed** — a persistent, per-user history you *do* render, and the only way the
   Mini-App itself can show the change.

So the feed is not a nice-to-have notifications screen: it is how an open Mini-App discovers that the
appointment it is displaying is no longer what it says.

### Endpoints — all under `/api/v0/client/notifications`

| Method & path | Returns |
|---|---|
| `GET ?page=0&size=20` | Page of feed items (same `{ content, page }` envelope as §10), **newest first**, across **all shops** |
| `GET /unread-count` | `{ "unread": 3 }` — the badge |
| `POST /{id}/read` | The item, now read. Idempotent: an already-read item keeps its original `readAt` and still returns 200 |
| `POST /read-all` | `{ "unread": 0 }` — bulk badge clear |

There is no shop parameter: a client's feed spans every salon they have booked with, keyed to their
own account.

### Response shape

```json
{
  "content": [
    {
      "id": 4412,
      "type": "BOOKING_ACCEPTED",
      "title": "Запись подтверждена",
      "body": "Barber One подтвердил вашу запись на 30 июля в 14:00.",
      "appointmentId": 987,
      "shopExternalId": "11111111-1111-1111-1111-111111111111",
      "shopName": "Barber One",
      "createdAt": "2026-07-27T18:32:11",
      "read": false
    }
  ],
  "page": { "size": 20, "number": 0, "totalElements": 1, "totalPages": 1 }
}
```

Note there is **no `shopPublicCode`** here — the feed carries only the UUID, which is still a valid
`shopRef` if you deep-link to the shop from a notification.

- `title`/`body` are **already localized and frozen** at write time in the language the user had
  then. Render them as-is — do not translate, and expect older rows to keep an older language if the
  user switched.
- `appointmentId` is the routing primitive: tapping an item should open that appointment. Since there
  is no single-appointment endpoint (§10), resolve it from the list you already hold, or re-fetch
  `GET /client/appointments` and match on `appointmentId`.
- `shopExternalId`/`shopName` come from a snapshot taken when the row was written, so they survive a
  shop rename or deletion. On a malformed snapshot both degrade to `null` — guard the deep link.
- `createdAt` is an ISO-8601 **string** here (unlike the availability endpoint's arrays).

### Event types a client can receive

Six, and no others — the remaining `FeedEventType` values belong to the merchant feed and never
appear in a client's:

| `type` | Fired when |
|---|---|
| `BOOKING_RECEIVED` | Request sent to a require-confirmation shop — "awaiting the master" |
| `BOOKING_CONFIRMED` | Booking confirmed at an auto-confirm shop |
| `BOOKING_ACCEPTED` | The master accepted a pending request |
| `BOOKING_DECLINED` | The master declined it (`body` may carry their reason) |
| `BOOKING_CANCELLED` | The master cancelled a confirmed booking |
| `BOOKING_REMINDER` | Pre-appointment reminder |

### What actually produces a row

| What happens | Client push | Feed row | When |
|---|---|---|---|
| Client books, auto-confirm shop | Confirmation | `BOOKING_CONFIRMED` | After a short grace delay (~2–3 min), **not** at booking time |
| Client books, approval shop | Immediate | `BOOKING_RECEIVED` | At booking |
| Master accepts | Immediate | `BOOKING_ACCEPTED` | At accept |
| Master declines | Immediate | `BOOKING_DECLINED` | At decline |
| Master cancels a confirmed booking | Immediate | `BOOKING_CANCELLED` | At cancel |
| Reminder fires | Immediate | `BOOKING_REMINDER` | Before the slot |
| Client reschedules into an approval shop | Immediate | `BOOKING_RECEIVED` | At reschedule |
| **Client cancels or reschedules** | — | **none** | They did it themselves |
| **Master moves the time of a confirmed booking** | — | `BOOKING_CONFIRMED` | Only when the re-scheduled confirmation fires, carrying the new time |

Two consequences worth designing around:

- **The auto-confirm delay is visible.** Book at an auto-confirm shop and the feed is empty for a
  couple of minutes. Don't render "no notifications yet" as if something failed — the booking
  response already told you the status.
- **A master moving your time is the quietest change in the system.** There is no immediate "the
  shop moved your appointment" event; the user finds out from the re-scheduled confirmation. Until
  that changes server-side, a client who opens the app in between sees the new time with no
  explanation, so re-fetching the appointment list on app focus matters more than the feed does.

### Polling

Poll `GET /unread-count` — it is a single indexed count, cheap enough to call on app focus and on a
slow timer (30–60 s) while the app is open. Fetch the page itself only when the user opens the
screen. Mark read on open (`/read-all`) or per item on tap (`/{id}/read`); both are idempotent, so
retries are safe.

**Refresh appointments alongside the badge.** The feed tells you *that* something changed; the
appointment list is what tells you *what it is now* — and for a master-moved time (above) it is the
only signal at all.

---

## 13. Error code reference

| HTTP | `code` | Meaning / what to show |
|---|---|---|
| 404 | `CLNB_1_1` | Shop not found or inactive |
| 403 | `CLNB_1_2` | Online booking disabled for this shop |
| 400 | `CLNB_1_3` | Shop has no work schedule configured |
| 400 | `CLNB_1_4` | Slot search sent neither `serviceVariantIds` nor `rescheduleAppointmentId` (or an empty variant list) — the picker submitted with nothing selected |
| 400 | `CLNB_1_5` | One variant appears more than 10 times in `serviceVariantIds` — cap the stepper client-side so this is unreachable |
| 403 | `CLNB_2_1` | Phone not verified → run §6 |
| 400 | `CLNB_2_2` | Contact payload invalid/stale/not yours → retry §6 |
| 403 | `CLNB_3_1` | Client blocked by this shop → "contact the salon directly" |
| 403 | `CLNB_3_4` | Terms/privacy not accepted → send the user back to the setup wizard (§5) |
| 409 | `CLNB_3_2` | Per-shop active-booking limit reached → cancel an existing booking at this shop |
| 409 | `CLNB_3_3` | Platform-wide active-booking limit reached (across all shops) → cancel one anywhere |
| 409 | `CLNB_4_1` | Appointment no longer active |
| 409 | `CLNB_4_2` | Cancellation deadline passed |
| 409 | `CLNB_4_3` | Reschedule deadline passed |
| 400 | `CLNB_4_4` | Too soon (min lead time) |
| 400 | `CLNB_4_5` | Too far ahead (max advance window) |
| 409 | `CLNB_4_6` | Reschedule limit reached for this appointment |
| 409 | `CLNB_4_7` | Pending request can't be rescheduled → cancel + rebook |
| 409 | `APPT_3_5` | Slot conflict — someone took it; refresh availability |
| 400 | `APPT_3_6` | Outside working hours |
| 404 | `APPT_3_1` | Appointment not found (or not yours) |
| 404 | `APPT_2_1` | Selected service variant not found |
| 400 | `APPT_3_8` | Total duration is zero |
| 404 | `NM_5_1` | Notification feed item not found (or not yours) — §12 |

---

## 14. Integration checklist

1. Open deep link → `client-login` → store `token`, take the shop UUID from `startParam`
   (or let the user type the 8-digit public code — either works as `shopRef`).
2. `GET /client/me` → if `!onboardingComplete` show the wizard → `POST /client/onboarding/profile`.
3. If `!phoneVerified` → `requestContact()` → `POST /client/phone/verify` (booking needs it).
4. `GET /client/shops/{shopRef}` → render services; respect `onlineBookingEnabled` /
   `requireConfirmation`. Where a service has `optionSets`, render them as dropdowns and resolve the
   selection to a `variantId` via `selectedOptionIds` (§7) — never recompute price or duration.
   For a browse-by-category screen, add
   `GET /client/shops/{shopRef}/categories/tree` and join its leaf `serviceIds` to the services you
   already have — and always render `uncategorizedServiceIds` too (§7a).
5. User selects variants → `POST /client/available-slots/search` → render the month
   (**dates are arrays**). Per day, lead with `smartSlots` and put `slots` behind a "show all times"
   toggle — falling back to `slots` when there are no suggestions (§8).
6. User picks a slot → `POST /client/appointments/book` → branch on `CONFIRMED` vs `PENDING`.
   A `409` here means the slot went while they were choosing — re-run step 5 rather than retrying.
7. `GET /client/appointments?scope=upcoming` for "my bookings" and `scope=history` for the past tab —
   ask for the scope, don't filter by status yourself (§10). Drive the action buttons off
   `canCancel` / `canReschedule`, and render `SCHEDULED` exactly like `CONFIRMED`.
8. Cancel → `POST /client/appointments/{id}/cancel` (body optional). Reschedule → re-run step 5 with
   `rescheduleAppointmentId` instead of `serviceVariantIds`, then
   `POST /client/appointments/{id}/reschedule`; the appointment's own slot comes back available
   because its reservation is excluded (§11), and the response may come back `PENDING` at a
   require-confirmation shop.
9. Notifications: poll `GET /client/notifications/unread-count` for the badge, `GET
   /client/notifications` for the screen, and **re-fetch the appointment list on app focus** — a
   master-moved time produces no immediate event (§12).

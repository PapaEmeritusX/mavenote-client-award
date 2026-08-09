# Backend change: the slot search now knows you're rescheduling

**Repo:** DRIFT-BACKEND · **Affects:** `mavenote-client` (client Mini-App)
**Status:** merged backend-side, additive, nothing breaks until you opt in.

---

## TL;DR

`POST /api/v0/client/available-slots/search` accepts a new field:

```jsonc
// NEW booking — unchanged
{ "shopRef": "72086687", "year": 2026, "month": 7, "serviceVariantIds": [11, 12] }

// RESCHEDULING an existing appointment — new
{ "shopRef": "72086687", "year": 2026, "month": 7, "rescheduleAppointmentId": 1234 }
```

Send **exactly one** of `serviceVariantIds` or `rescheduleAppointmentId`.

When `rescheduleAppointmentId` is set, the appointment's own reservation is excluded from the
availability calculation, and the slot duration comes from that appointment instead of the catalog.

**Two documented workarounds in `docs/client-booking-api.md` §11 are now obsolete and must be
deleted** — see "Docs to fix" below. If you leave them, the app will hand-inject slots the server
now returns, and send variant ids the server now ignores.

---

## The bug this fixes

A client wants to move a 3-hour appointment from 14:00 to 15:00.

The appointment occupies 14:00–17:00. The slot search counted that reservation as a conflict — the
booking blocked the very window it was sitting on — so 15:00 came back unavailable, along with
every other start time that overlapped its own three hours. The client could not move it at all
without first cancelling.

The sharp part: `POST /appointments/{id}/reschedule` **always excluded** the appointment's own
reservation when validating. So the server would have happily accepted 15:00 — the search just
never offered it. Search and validator disagreed, and the search was the stricter of the two.

That is why §11 of the current docs tells you to add those slots yourself. You no longer should.

---

## What to change in the app

### 1. The reschedule picker sends the appointment id

```diff
- const variantIds = appointment.services.map(s => s.variantId)
- const body = { shopRef, year, month, serviceVariantIds: variantIds }
+ const body = { shopRef, year, month, rescheduleAppointmentId: appointment.appointmentId }
```

The new-booking picker is untouched — it keeps sending `serviceVariantIds`.

### 2. Delete the manual slot injection

Whatever code adds "small nudges on the same day (14:00 → 14:15)" by hand, or filters the current
slot out of the styling because it came back as taken — remove it. The server now returns those
slots as genuinely available. Keeping the workaround will produce duplicates.

You may still want to **mark** the appointment's current slot as *current* rather than just
available, so the user can see where they are moving from. That is presentation, not correction.

### 3. Stop deriving variant ids for reschedule

`appointment.services.map(s => s.variantId)` is no longer needed on this path. If you send it
alongside `rescheduleAppointmentId`, it is **ignored** (see reasoning below) — so remove it rather
than leaving a field that looks meaningful and isn't.

This also removes a failure mode: that mapping used to break with `404 APPT_2_1` when the shop had
deleted a variant since the booking. A reschedule search can no longer fail that way, because it
never touches the live catalog.

### 4. Handle one new error

| HTTP | `code` | When | What to show |
|---|---|---|---|
| 400 | `CLNB_1_4` | Neither `serviceVariantIds` nor `rescheduleAppointmentId` sent, or an empty variant list | *Выберите хотя бы одну услугу.* — a client should never see this; it means the picker submitted with nothing selected |

And one existing code now reachable from this endpoint:

| HTTP | `code` | When |
|---|---|---|
| 404 | `APPT_3_1` | `rescheduleAppointmentId` is not the caller's appointment, or belongs to a different shop than `shopRef` |

`403 CLNB_1_2` (online booking disabled) and the rest behave exactly as before.

---

## Reasoning — the bits that will look odd otherwise

**Why an appointment id, and not a reservation id?**

The merchant API takes `excludeReservationIds` directly. The client API deliberately does not.
Excluding a reservation means blanking a slot out of the availability answer — so if a client could
name any reservation id, they could pass ids in a loop, diff the results, and read back exactly what
a shop has booked and when. Taking an *appointment* id lets the server check it belongs to the
caller before resolving the reservation itself. A client can only ever exclude their own booking.

Same reason the client API still won't accept a raw `totalDurationMinutes` the way the merchant one
does: every input that shapes the answer is derived server-side.

**Why are `serviceVariantIds` ignored when rescheduling?**

`reschedule` validates the new slot against the appointment's **contract snapshot** — the frozen
name/price/duration captured when it was booked — not against the live catalog. If the search sized
slots from the catalog while the validator used the snapshot, the two would disagree again the
moment a shop re-timed a service: the picker would offer a 60-minute slot for what the validator
still measures as 90.

So on this path the duration comes from the appointment. Sending variant ids is harmless but
meaningless, which is why step 3 says to drop them.

**Why does a different shop 404 instead of just ignoring it?**

Excluding a reservation that could never appear in that shop's results would silently do nothing —
the client would see an unchanged, still-wrong grid with no indication why. Failing loudly is the
only way that surfaces as a bug rather than as "the picker is weird".

---

## Docs to fix in `mavenote-client`

`docs/client-booking-api.md`:

1. **§8** — add `rescheduleAppointmentId` to the request example and say exactly one of the two
   fields is required.
2. **§11 → "Two traps that will cost you a day"** — trap 1 ("The slot search does not know you are
   rescheduling… there is no server-side 'exclude this appointment' parameter") is **no longer
   true**. Replace it with the new field. Trap 2 ("You need the variant ids to search") is no longer
   true *for reschedule*; it still applies to a fresh booking, so narrow it rather than deleting it.
3. **§13 error table** — add the `CLNB_1_4` row.

Also update the request type in `app/types/api/client.ts` so `serviceVariantIds` is optional and
`rescheduleAppointmentId?: number` exists.

---

## Backend reference (for anyone who needs to check)

- `ClientTimeSlotRequestDto` — the new field, with the full rationale in its javadoc
- `ClientBookingService.searchAvailableSlots` / `applyRescheduleContext` — exclusion + duration
- `ClientBookingService.loadOwnedForRead` — the ownership check (non-locking, unlike the write path)
- `ClientBookingServiceTest` — 7 tests covering the exclusion, the duration precedence, another
  client's appointment, another shop's appointment, the empty-services rejection, the untouched
  new-booking path, and that no row lock is taken

# Onboarding screen — design

Date: 2026-07-26
Status: approved, ready for an implementation plan
Scope: `/onboarding` screen + moving the onboarding stage gate

---

## 1. Why this screen exists

The backend guide is explicit about the stakes: the name stored by
`POST /v0/client/onboarding/profile` is **what the master sees**. A booking
creates or matches the merchant's address-book contact from it, so the
Telegram-seeded nickname is not sufficient. This screen exists to turn
`Ali🔥` into `Ali Valiyev`.

Everything else about it — where it sits in the funnel, what it asks, what it
does afterwards — follows from that one requirement.

## 2. Decisions

| Decision | Choice | Why |
|---|---|---|
| Prefill | Prefill `firstName` from `me.firstName`, plus a hint that the salon sees this name | Fewest taps for users whose Telegram name is already real. The endpoint doubles as edit-my-name, so a nickname that slips through stays correctable rather than permanent. |
| Submit affordance | In-page `<Button>`, not the Telegram MainButton | Matches `join.vue`, the only real screen. MainButton no-ops entirely outside Telegram (`getWebApp()` returns null), which would make the flow untestable in a desktop browser at `dev-client.mavenote.com`. |
| Terms links | Label text only, no anchors | `/terms` and `/privacy` are both `AppPlaceholder` — linking them sends users to "Этот экран ещё не готов." on the documents they were just asked to accept. Also avoids the reka-ui trap where an anchor inside a `Label` both navigates and toggles the box. |
| Gate position | Onboarding gates **booking routes only** | Let people browse services and prices before being asked who they are. Makes onboarding symmetric with phone verification, which already works this way. |
| Gate chain | onboarding → phone verification → auto-book | The user taps Book once and answers whatever is missing. **The auto-book half is Spec 2** (§10). |
| Spec width | This screen + the gate change | Three of the four screens in the booking funnel are placeholders. Building a resume mechanism now means building a consumer for producers that do not exist. |

## 3. Scope

**In scope**

- `app/pages/onboarding/index.vue` — replace the placeholder with the real screen
- `app/components/ui/checkbox/` — vendor a Checkbox (none exists)
- `app/lib/clientStage.ts` — move the onboarding gate to booking routes only
- `app/lib/onboardingNext.ts` — new, pure destination resolver
- `app/lib/profileForm.ts` — new, pure validation
- `i18n/locales/{ru,uz,en}.json` — six new keys
- `tests/lib/` — two new specs, one updated

**Out of scope**

- The booking-intent store and auto-book execution (Spec 2)
- Writing real terms/privacy copy
- Component/page tests — vitest has no Nuxt auto-import stubbing today, and
  adding it (`@nuxt/test-utils`, `setupFiles`) is its own piece of work
- Any change to `middleware/onboarding.ts`

## 4. The gate change

`app/lib/clientStage.ts` currently gates **every** path on onboarding:

```ts
if (!me.onboardingComplete) {
  return targetPath === '/onboarding' ? null : '/onboarding'
}
if (isBookingRoute(targetPath) && !me.phoneVerified) {
  return targetPath === '/verify-phone' ? null : '/verify-phone'
}
```

It becomes one booking-scoped block, ordered so identity is settled before the
phone:

```ts
if (isBookingRoute(targetPath)) {
  if (!me.onboardingComplete) return '/onboarding'
  if (!me.phoneVerified) return '/verify-phone'
}
return null
```

Notes:

- The `targetPath === '/onboarding' ? null` self-allow is **deleted, not
  moved**. It is no longer reachable logic: `/onboarding` is not a booking
  route, so it falls through to `return null` for every caller.
- Same for the `/verify-phone` self-allow.
- Consequence, deliberate: an already-onboarded client can navigate to
  `/onboarding` and correct their name. The backend supports this — acceptance
  is one-way, so re-POSTing never revokes it.
- Consequence, deliberate: an un-onboarded client can reach `/join`,
  `/shop/:id` and `/appointments`. That is the point of the change.
  `/appointments` returns an empty page while the phone is unverified, which
  is the documented backend behaviour, not a bug.

## 5. Post-success routing — `app/lib/onboardingNext.ts`

The screen must navigate itself. `resolveClientStage` returns `null` for
`/onboarding` whether or not onboarding is complete, and
`tests/lib/clientStage.test.ts` asserts the completed case is allowed — so a
page that merely flips state and waits strands the user on the wizard.

```ts
import { resolveClientStage } from '~/lib/clientStage'
import type { ClientMe } from '~/types/api/client'

/**
 * Where a client goes once onboarding succeeds.
 *
 * Pure so the policy is testable without a router, matching clientStage.ts.
 * The second resolveClientStage pass is not redundant: a destination that is
 * itself gated (a booking route needing phone verification) must not be
 * entered just because onboarding finished.
 */
export function resolveAfterOnboarding(
  me: ClientMe,
  shopExternalId: string | null,
): string {
  const dest = shopExternalId ? `/shop/${shopExternalId}` : '/join'
  return resolveClientStage(me, dest) ?? dest
}
```

`shopExternalId` comes from `auth.shopExternalId`, which originates in the
login response's HMAC-verified `startParam`. Never `initDataUnsafe.start_param`.

This function is the seam Spec 2 plugs into: when a pending booking intent
exists, it will resolve to the booking route instead of the shop card.

## 6. Validation — `app/lib/profileForm.ts`

Pure, tested in `tests/lib/`, mirroring the backend contract exactly.

```ts
export const NAME_MAX_LENGTH = 100

export type ProfileFormInput = { firstName: string; lastName: string }

export type ProfileFormResult =
  | { ok: true; body: Omit<OnboardingProfileRequest, 'termsAccepted'> }
  | { ok: false; field: 'firstName' | 'lastName'; error: string }

export function validateProfile(input: ProfileFormInput): ProfileFormResult
```

Rules:

- Trim both fields before anything else.
- `firstName` non-empty after trimming → else `{ field: 'firstName', error:
  'onboarding.firstNameRequired' }`.
- Either field over `NAME_MAX_LENGTH` → `'onboarding.nameTooLong'`.
- Blank `lastName` is emitted as **`null`, never `''`**. The backend stores
  blank as null, so sending an empty string leaves client and server
  disagreeing about what was stored until the next `GET /me`.
- `termsAccepted` is not validated here — it gates the button (§7) and is
  always sent as `true`. Never send `false`: acceptance is one-way server-side,
  so a `false` would silently no-op rather than revoke.

`error` values are i18n **keys**, following `join.vue`'s convention of storing
a key in the error ref and rendering `t(error)`.

## 7. The screen — `app/pages/onboarding/index.vue`

Structure follows `join.vue`: a single `<section class="flex min-h-dvh
flex-col items-center justify-center gap-6 p-8">`, fields and button
constrained to `w-full max-w-xs`, local `submitting` ref, error ref holding an
i18n key.

**Page meta.** `definePageMeta({ middleware: 'onboarding' })`. This is what
makes a direct hard load work — `auth.global.ts` returns early while `isReady`
is false, and the onboarding middleware's `ensureMe()` is what populates the
store. No redirect loop is possible now that `resolveClientStage` returns
`null` for this path unconditionally.

**Prefill.** On setup, seed `firstName`/`lastName` from `client.me` — both are
`string | null` on `ClientMe`, so coalesce to `''` — and
pre-tick the checkbox when `me.termsAccepted`. When `me.onboardingComplete` is
already true the screen is in edit mode; the button reads `common.save`
instead of `onboarding.submit` — an existing key, so no new string.

**Fields.** `Input.vue` declares no `type`, `inputmode`, `autocomplete` or
`maxlength`, so all of them are passed at the call site:

| | firstName | lastName |
|---|---|---|
| `type` | `text` | `text` |
| `inputmode` | `text` | `text` |
| `autocomplete` | `given-name` | `family-name` |
| `maxlength` | `100` | `100` |
| `enterkeyhint` | `next` | `done` |

`type` and `inputmode` are fixed and never changed reactively —
`docs/keyboard.md` records that keyboard height changes with input type, and
that change is what causes the bounce and caret detach.

`maxlength` means `onboarding.nameTooLong` is a defensive backstop, not the
normal path, and keeps the copy free of a hardcoded `100`.

**Keyboard.** Each input gets `@focus="onFocus"`:

```ts
function onFocus(event: FocusEvent) {
  scrollFocusedInputIntoSafeArea(event.target as HTMLElement, { single: true })
}
```

- The element comes from `event.target`; `Input.vue` exposes no ref to the
  inner `<input>`.
- Called **after** focus lands, not before. `adjust()` bails via `finish()`
  when `document.activeElement !== targetEl`. The "scroll first, focus last"
  rule in `docs/keyboard.md` is keypad-scoped and does not apply here.
- `{ single: true }` is required. The default branch fires fixed checkpoints
  at `[0,150,350,600]`, and the composable's own comment records a 320ms
  checkpoint firing before the keyboard existed, measuring a full-height
  viewport, computing `delta=0` and never scrolling — leaving lower fields
  under the keyboard.

**What the screen must not do**

- No `.kp-field` — that class exists only because keypad targets are
  non-focusable divs; `GlassNumericKeypad` already excludes real inputs by tag.
- No `.wizard-scroll` container. `useKeyboardAwareFocus` only matches
  `.main-content`; an inner `.wizard-scroll` would make it silently scroll the
  wrong element. (Equally, do not delete the dead `.wizard-scroll` token from
  `GlassNumericKeypad.vue` — `docs/keyboard.md` says leave it.)
- No own scroll container, no `overflow`/`height` on the section, and
  `min-h-dvh` not `min-h-screen`. The layout's `.main-content` is load-bearing.
- No viewport-meta change, and never `interactive-widget=resizes-content`.
- No fixed header. If one is ever added it must carry `class="merchant-header"`.
- No spinner, skeleton, progress bar or toast — no page in the app uses one.
  In-flight state is `:disabled` plus the `onboarding.saving` label.

**Submit gate.** `!submitting && accepted === true && firstName.trim()` is
non-empty. `accepted === true` is an identity check, not truthiness: reka-ui's
model is `boolean | 'indeterminate' | null` and `'indeterminate'` is truthy.

**Submit.**

```ts
async function submit() {
  if (submitting.value) return
  const validated = validateProfile({ firstName: firstName.value, lastName: lastName.value })
  if (!validated.ok) { error.value = validated.error; return }

  submitting.value = true
  error.value = null
  const result = await updateProfile({ ...validated.body, termsAccepted: true })
  submitting.value = false

  if (!result.success) { /* §8 */ return }

  meCache.invalidate()
  await navigateTo(resolveAfterOnboarding(result.data, auth.shopExternalId), { replace: true })
}
```

- No `try`/`catch`. `request()` never throws; a catch block would be
  unreachable and would mislead the next reader into skipping the
  `!result.success` branch.
- Navigate off `result.data`, not `client.me`. `capture()` has already written
  the store, but reading the returned value avoids any question about store
  timing, and `client.me` can be null after a 401 chain cleared it.
- `meCache.invalidate()` after success. `updateProfile` does not clear it
  today; benign now because the middleware only calls `ensureMe()` when
  `client.me` is null, but a 3s-stale pre-onboarding `me` could otherwise
  bounce a user back into the wizard.
- `await navigateTo(..., { replace: true })` — plain, not returned. The
  "must be returned" rule is middleware-only; pages navigate directly, as
  `join.vue` does.
- On failure the form state is left completely intact and the button
  re-enables.

## 8. Error handling

Validation errors render under the offending field, with `border-danger` on
that field. Cleared on the next edit of that field.

Request errors:

```ts
// This endpoint's validation 400 carries no error code — the backend
// documents none — so i18nKeyForCode() would render the generic
// "Что-то пошло не так" for what is usually a fixable input problem.
// Client-side validation (§6) should make this unreachable; the branch is
// the honest fallback for the case where it is not.
error.value = result.error.httpStatus === 400
  ? 'onboarding.submitFailed'
  : i18nKeyForCode(result.error.code)
```

Rendered as `<p v-if="error" class="mt-2 text-center text-sm text-danger">{{ t(error) }}</p>`.

Never render or branch on `result.error.message` — it is backend-localized
display text. Business branching is on `code` only; the `httpStatus` check
above is a display fallback for an uncoded response, and the comment says so.

A network failure arrives as `code: 'NETWORK_ERROR'`, `httpStatus: 0` and maps
to `errors.unknown`. Accepted as-is; a distinct offline message is not in
scope.

## 9. New i18n keys

Six keys under the existing `onboarding` namespace. The five existing values
(`title`, `firstName`, `lastName`, `acceptTerms`, `submit`) stay untouched.
Written into `ru.json` first — it is the reference side of the parity
assertions — then `en.json` and `uz.json` in the same position.

| Key | ru | en | uz |
|---|---|---|---|
| `nameHint` | Салон увидит это имя — укажите настоящее. | The salon will see this name — please use your real one. | Salon shu ismni ko'radi — haqiqiy ismingizni yozing. |
| `optional` | необязательно | optional | ixtiyoriy |
| `firstNameRequired` | Укажите имя. | Please enter your first name. | Ismingizni kiriting. |
| `nameTooLong` | Слишком длинное имя. | That name is too long. | Ism juda uzun. |
| `submitFailed` | Не удалось сохранить. Проверьте данные и попробуйте ещё раз. | Couldn't save. Check the fields and try again. | Saqlab bo'lmadi. Ma'lumotlarni tekshirib, qayta urinib ko'ring. |
| `saving` | Сохраняем… | Saving… | Saqlanmoqda… |

Orthography follows each file's existing conventions: RU uses the single
ellipsis character `…` and the em dash `—`; UZ uses the straight apostrophe
`'`; EN is sentence case and says "salon".

No interpolation placeholders are used anywhere. The locale test checks key
parity only and cannot see a dropped `{max}`, so avoiding placeholders removes
a class of silent failure rather than requiring a new assertion.

## 10. Handoff to Spec 2 (the booking funnel)

This spec deliberately stops at the seam. When the booking flow is specced it
must supply:

1. A pending-intent store (in memory — the `no persisted user data`
   non-negotiable rules out persistence, and a page reload legitimately
   discards the selection).
2. An extension of `resolveAfterOnboarding` — or a sibling `resolveNextGate` —
   that returns the booking route when an intent is pending, so the chain runs
   onboarding → phone verification → auto-book.
3. A defined failure path for the auto-book, because the slot can go stale
   while the user types: `APPT_3_5` (taken), `CLNB_4_4` (too soon),
   `CLNB_3_2`/`CLNB_3_3` (booking limits).
4. A decision on whether `termsAccepted` becomes a hard client-side gate at
   booking time. `docs/design.md` §15 records that the backend currently
   records but does not enforce it.

## 11. Testing

| File | Covers |
|---|---|
| `tests/lib/profileForm.test.ts` (new) | trimming, required firstName, 100-char cap on both fields, blank lastName → `null` not `''` |
| `tests/lib/onboardingNext.test.ts` (new) | shop id present → `/shop/:id`; absent → `/join`; a gated destination re-resolves through `resolveClientStage` rather than being entered |
| `tests/lib/clientStage.test.ts` (update) | the moved gate: un-onboarded client may reach `/join`, `/shop/:id`, `/appointments`; may not reach a booking route; booking route resolves onboarding before phone |
| `tests/i18n/locales.test.ts` (unchanged) | passes once all six keys land in all three files |

Convention followed: one `describe` per exported function, behaviour-phrased
`it`s, a comment on any non-obvious case. No component tests (§3).

## 12. Known unverified

**No keyboard behaviour in this app has been confirmed on real iOS hardware.**
This screen is the app's first native-software-keyboard flow — `/join`
deliberately avoids the keyboard entirely with `inputmode="none"` plus
`GlassNumericKeypad`. `CLAUDE.md` treats an on-device pass as required before
shipping any typing flow. That pass is required here, specifically:

- whether `{ single: true }` reveals the second field on a real late keyboard
- whether the submit button lands in the iOS keyboard strip at any viewport
- whether navigating from this screen's text fields to `/join`'s
  `inputmode="none"` field leaves a native keyboard alive. `docs/keyboard.md`
  documents this hazard *within* a screen; it says nothing about crossing
  between screens, and it must not be assumed either way.

Nothing in this spec was validated on a device. The reasoning above is drawn
from `docs/keyboard.md`, the composables' own on-device comments, and the
backend guide.

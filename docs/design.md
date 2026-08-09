# mavenote-client — Base Scaffold Design

**Date:** 2026-07-25
**Status:** Approved design, pending implementation plan
**Scope:** Project foundation only. No feature pages are built — routes exist as guarded placeholders.

---

## 1. Purpose

Mavenote's merchant Mini App (`kapitel`) is in production. Clients — the people who book
appointments — need their own Telegram Mini App. It talks to the same Drift backend, but
through a separate API surface (`/api/v0/client/**`) with different conventions, and
authenticates against a **different Telegram bot**.

This spec covers the base: repo, build, Telegram integration, auth, API layer, theming,
i18n, and routing skeleton. Booking, onboarding, and appointment UI are out of scope and
get their own specs.

**Reference:** `/Users/karim/IdeaProjects/DRIFT-BACKEND/docs/api/client-booking-api.md`
(verified against backend branch `client-self-booking`).

---

## 2. Location and stack

New sibling repository at `/Users/karim/Projects/mavenote-client`. Fresh `git init`, no
remote configured — Karim adds it. Independent from `kapitel`: own dependencies, own
Docker image, own deploy workflow.

| Concern | Choice | Version |
|---|---|---|
| Framework | Nuxt, SPA (`ssr: false`), `srcDir: app/` | 4.5 |
| Styling | Tailwind via `@tailwindcss/vite`, CSS-first `@theme` | 4.3 |
| UI kit | `shadcn-nuxt` + `reka-ui` → `app/components/ui/` | 2.8 / 2.10 |
| State | Pinia via `@pinia/nuxt` | 4.0 |
| Telegram | `@telegram-apps/sdk-vue` + `telegram-web-app.js` | 2.0.31 |
| Calendar | `v-calendar` (`next` dist-tag — the Vue 3 line) | ^3.1.2 |
| i18n | `@nuxtjs/i18n` | 10.5 |
| Phone | `libphonenumber-js` | ^1.12 |
| Icons | `lucide-vue-next` | ^0.441 |
| Utils | `@vueuse/core`, `clsx`, `tailwind-merge`, `class-variance-authority` | latest |
| Test | Vitest + `@vue/test-utils` + `jsdom` | 3.2 |
| Runtime | Node 22 (Docker `node:22-alpine`) | — |

**No `tailwind.config.js`.** Tailwind v4 is configured entirely in CSS. This deliberately
avoids the dual v3/v4 conflict documented in kapitel's `DUAL_COMPONENT_LIBRARY_SETUP.md`.

**No `pinia-plugin-persistedstate`.** Kapitel's security policy forbids persisting
user-scoped data; omitting the plugin enforces that structurally rather than by convention.

### Deliberately not carried over from kapitel

`vue-yandex-maps`, `vue-cal`, `simple-vue-camera`, `@netlify/functions`, `radix-vue`
(superseded by `reka-ui`), `tailwindcss@3` + `@nuxtjs/tailwindcss`, `patch-package`,
`@headlessui/vue`, `embla-carousel`, `vue3-touch-events`. Swipe gestures, if needed, come
from `@vueuse/core`.

---

## 3. Directory layout

```
mavenote-client/
├── app/
│   ├── app.vue
│   ├── assets/css/main.css
│   ├── components/
│   │   ├── ui/                    shadcn primitives
│   │   └── GlassNumericKeypad.vue
│   ├── composables/
│   │   ├── telegram/              useTelegram, useTelegramBackButton,
│   │   │                          useHapticFeedback, useMainButton,
│   │   │                          useTelegramContact
│   │   ├── client/                one composable per API area (§5)
│   │   ├── useApi.ts
│   │   ├── useKeyboardState.ts
│   │   ├── useKeyboardAwareFocus.ts
│   │   ├── useKeypadCaret.ts
│   │   └── usePhoneFormat.ts
│   ├── layouts/default.vue
│   ├── lib/                       wire.ts, asyncCache.ts, utils.ts, logger.ts
│   ├── middleware/                auth.global.ts, onboarding.ts
│   ├── pages/                     §7
│   ├── plugins/                   telegram.client.ts, v-calendar.client.ts
│   ├── stores/                    auth.ts, client.ts
│   └── types/                     api/, telegram.d.ts
├── i18n/locales/                  ru.json, uz.json, en.json
├── tests/
├── docs/keyboard.md
├── .env.example
├── Dockerfile
├── docker-compose.yml
├── nuxt.config.ts
├── vitest.config.ts
├── CLAUDE.md
└── README.md
```

---

## 4. Telegram integration

### 4.1 Plugin — `app/plugins/telegram.client.ts`

Ported from kapitel and cleaned. Responsibilities:

- Initialize `@telegram-apps/sdk-vue`; call `ready()` and `expand()`.
- Disable vertical swipes so the app cannot be dismissed by an in-app scroll gesture.
- Publish safe-area insets as CSS variables — `--tg-safe-area-inset-*` (device notch) and
  `--tg-content-safe-area-inset-*` (Telegram's own chrome) — and re-publish them on the
  `safe_area_changed` / `content_safe_area_changed` events.
- Set `--tg-in-telegram: 1` so CSS can branch on running inside Telegram.
- Pin all Telegram chrome colors to `#000000` (§8).
- Capture `initDataUnsafe.user.language_code` for i18n and the `Accept-Language` header.

The plugin does **not** read `themeParams` for colors. The app is single-theme (§8), so
adopting the user's Telegram light theme would produce a mismatch.

### 4.2 Composables — `app/composables/telegram/`

| Composable | Responsibility |
|---|---|
| `useTelegram` | Typed `WebApp` accessor, `isTelegram`, `platform`, `isVersionAtLeast(v)` |
| `useTelegramBackButton` | Show/hide + handler wiring, ported from kapitel |
| `useHapticFeedback` | Impact / notification / selection, ported |
| `useMainButton` | Text, color, loading, enabled, click handler |
| `useTelegramContact` | **New.** See below. |

`useTelegramContact` wraps `WebApp.requestContact(callback)` and returns the **raw signed
payload string** that `POST /client/phone/verify` expects — the
`contact=…&auth_date=…&hash=…` value, not the parsed object. It must:

- Guard on `isVersionAtLeast('6.9')`; older clients get the fallback path directly.
- Handle the documented callback shape `(shared: boolean, response?: { status, response, responseUnsafe })`
  and extract `response.response`.
- Treat user decline as a normal outcome, not an error.
- Expose the fallback: open `t.me/<CLIENT_BOT>?start=verify_phone`, then poll
  `GET /client/me` until `phoneVerified` flips.

---

## 5. API layer

### 5.1 Contract differences from kapitel

The client surface returns **raw JSON with no envelope**. Kapitel's `apiProcessor` exists
almost entirely to unwrap `DriftResponse` (`{ status: "SUCCESS", data: … }`) and its
`WARNING` / appointment-status special cases. All of that is removed.

What is kept from kapitel's `useApi`:

- Bearer token injection from the auth store.
- `Accept-Language` derived from the active i18n locale.
- 401 recovery: one silent re-auth plus a single retry via `withReauthRetry`
  (ported from `lib/asyncCache.ts`), falling back to `handleAuthError` only on a
  persistent failure. This avoids the logout → token-cleared → reopen → fresh-login churn.

### 5.2 Result and error types

```ts
type ApiResult<T> =
  | { success: true;  data: T }
  | { success: false; error: ApiError }

interface ApiError {
  code: ClientErrorCode | string   // "CLNB_2_1" — stable, branch on this
  status: string                   // "FORBIDDEN"
  message: string                  // localized RU by default — display only
  errors: string[] | null
  httpStatus: number
}
```

`app/types/api/errorCodes.ts` declares `ClientErrorCode` as a union of every code in the
API doc §11 (`CLNB_1_1`…`CLNB_4_7`, `APPT_2_1`, `APPT_3_1`, `APPT_3_5`, `APPT_3_6`,
`APPT_3_8`) and exports `i18nKeyForCode(code)` mapping each to a locale key. Callers branch
on `code`; the backend's `message` is a fallback only when a code is unrecognized.

### 5.3 Wire-format normalization — `app/lib/wire.ts`

The backend is explicitly inconsistent: availability responses serialize dates as arrays
(`"date": [2026,7,25]`, `"startTime": [14,0]`) while appointment responses use ISO strings
(`"2026-07-25"`, `"14:00:00"`). Requests always take ISO strings.

`wire.ts` is the single place this is reconciled:

```ts
parseWireDate(v: [number,number,number] | string): CalendarDate  // { year, month, day }
parseWireTime(v: [number,number] | string): TimeOfDay            // { hour, minute }
toWireDate(d: CalendarDate | Date): string                       // "YYYY-MM-DD"
toWireTime(t: TimeOfDay): string                                 // "HH:mm:ss"
```

Both parsers accept either form so a future backend change to uniform ISO is a no-op here.
Normalization happens inside the API composables, so **no component ever sees an array
date**. Unit tested against every shape in the doc, including the month being 1-based in
the array form.

### 5.4 API composables — `app/composables/client/`

Each returns `ApiResult<T>` with normalized domain types, never raw wire DTOs.

| Composable | Endpoints |
|---|---|
| `useClientAuthApi` | `POST /v0/auth/client-login` |
| `useClientMeApi` | `GET /v0/client/me`, `POST /v0/client/onboarding/profile`, `POST /v0/client/phone/verify` |
| `useShopApi` | `GET /v0/client/shops/{shopRef}` |
| `useAvailabilityApi` | `POST /v0/client/available-slots/search` |
| `useAppointmentsApi` | `POST /v0/client/appointments/book`, `GET /v0/client/appointments`, `POST …/{id}/cancel`, `POST …/{id}/reschedule` |

Wire DTOs and normalized domain types live in `app/types/api/client.ts`, mirroring the doc.

`useClientAuthApi` is listed for completeness, but `POST /v0/auth/client-login` is
implemented in `stores/auth.ts` (§6.1) rather than as a composable — login must run before
any store-aware composable exists. There is no separate file.

### 5.5 Two ways to name a shop

Backend commits `cf193c7` and `8645d6d`, landed after this spec's first draft, gave every
shop an **8-digit public code** alongside its UUID. Anywhere the API takes a `shopRef` —
`GET /shops/{shopRef}`, and the request bodies for slot search and booking — either form
resolves:

| Form | Example | Source |
|---|---|---|
| UUID (`externalId`) | `1111…-1111` | the deep link, via `startParam` |
| Public code | `4821 3907` | printed, spoken, or typed by the user |

Consequences the code must honor:

- Request DTOs use the field name **`shopRef`**, not `shopExternalId`. Responses keep
  `shopExternalId` and add `publicCode`. Getting this wrong is a silent 400.
- Spacing and punctuation in a typed code are ignored, and a code never starts with `0`.
- A bad reference returns the same `404 CLNB_1_1` as a deactivated shop, so a wrong code
  and a dead shop are indistinguishable by design.
- The shop card should render `publicCode` grouped in fours.

The client app **does** offer a type-in-a-code entry path: `/join`, described in §7. It is
the one real screen in this scaffold.

---

## 6. Auth and session

### 6.1 `app/stores/auth.ts`

JWT in cookie `client_jwt` — 7 day `maxAge`, `sameSite: 'lax'`, `secure` in production.

`authenticate()` posts to `/v0/auth/client-login`. **`initData` is a request parameter, not
a JSON body** — sent as `application/x-www-form-urlencoded`. The 200 response carries
`token`, `phoneVerified`, `language`, `firstName`, and `startParam`.

`startParam` is HMAC-verified server-side and is the **only** trusted source of the shop
id. Strip the `shop_` prefix to get `shopExternalId`. Anything read from
`initDataUnsafe.start_param` client-side is ignored.

Ported from kapitel unchanged in behavior:

- JWT expiry decode with a 30-second clock-skew buffer.
- A stored in-flight promise so concurrent `authenticate()` calls dedupe to one request.
- `initializeAuth()` — reuse a valid token, otherwise authenticate fresh.
- Clearing the client store on fresh login, logout, and unrecoverable auth error.

Changed from kapitel: when `initData` is absent the redirect target is
`t.me/${config.public.clientBot}/app` read from runtime config. Kapitel hardcodes
`https://t.me/mavenote_master_bot/app`. Public paths (`/terms`, `/privacy`) are exempt from
the redirect.

### 6.2 `app/stores/client.ts`

Memory-only, no persistence. Holds `me: ClientMe | null`, `shopExternalId: string | null`,
a `shop` cache keyed by external id, and `clearClientData()`.

### 6.3 Middleware

`app/middleware/auth.global.ts` — while auth is not ready, let the page load and let the
splash handle it. Public paths `/`, `/terms`, `/privacy`, `/auth-error` bypass. Everything
else requires authentication.

`app/middleware/onboarding.ts` — named middleware applied to gated routes. It delegates to
a pure function so the policy is testable in isolation:

```ts
resolveClientStage(me: ClientMe | null, targetPath: string): string | null
```

Rules:

1. `me == null` → `/` (splash re-resolves).
2. `!me.onboardingComplete` → `/onboarding`.
3. `targetPath` matches `/shop/:id/book` and `!me.phoneVerified` → `/verify-phone`.
4. Otherwise `null` (allow).

Rule 3 gates the **booking confirmation step only**, not shop browsing. The backend serves
the shop card regardless of verification state, and blocking the browse view behind phone
verification would ask for a phone number before the user knows what they are booking.

This mirrors kapitel's `merchant-status.ts` + `stageRouting.ts` split, which has unit tests
in `tests/composables/stageRouting.test.ts`.

---

## 7. Routing skeleton

Every page renders a plain placeholder panel stating the route is not built yet — with one
exception, `/join`, which ships for real because the entry path is load-bearing. Routing,
layouts, guards, and auth are real everywhere; UI is not invented.

| Route | Purpose | Guard |
|---|---|---|
| `/` | Splash — authenticate, fetch `me`, resolve stage, redirect | public |
| `/auth-error` | Unrecoverable auth failure with retry | public |
| `/terms`, `/privacy` | Legal, reachable outside Telegram | public |
| `/onboarding` | Name + terms wizard → `POST /client/onboarding/profile` | auth |
| `/verify-phone` | `requestContact()` → `POST /client/phone/verify` | auth |
| `/join` | **Built.** Numeric keypad for a shop's 8-digit public code | auth + onboarding |
| `/appointments` | My bookings | auth + onboarding |
| `/shop/[shopId]` | Shop card, services, slot picking | auth + onboarding |
| `/shop/[shopId]/book` | Booking confirmation step | auth + onboarding + phone |

### Entry resolution

The deep link `t.me/<client_bot>/app?startapp=shop_<uuid>` is the primary entry point, and
the first booking normally arrives that way. `/` resolves as follows:

1. Authenticate. Server returns `startParam`.
2. `startParam` present → redirect to `/shop/<uuid>`.
3. `startParam` absent (a returning client tapping the bot's Mini App button, or someone
   who was handed a code rather than a link) → redirect to `/join`.

`/join` (§5.5) takes the 8-digit public code on a `GlassNumericKeypad`, resolves it through
`GET /shops/{shopRef}`, and forwards to `/shop/<uuid>` so every downstream route sees the
canonical form. It links out to `/appointments`, so a returning client who only wants to
check an existing booking is one tap away rather than trapped behind a keypad.

Neither branch of step 3 is required by the backend contract; both exist so that a client
without a deep link is never stranded.

---

## 8. Theme — single pitch-black monochrome

**One theme only.** No light mode, no auto mode, no toggle. The design reference is
Instagram's dark mode: true black, grayscale hierarchy, color reserved for destructive
actions.

Adding light mode later means adding one `:root.light { … }` block, because every component
references semantic tokens rather than literal colors.

### Tokens — `app/assets/css/main.css`

| Token | Value | Use |
|---|---|---|
| `--bg` | `#000000` | page background |
| `--surface` | `#0a0a0a` | cards, sheets, bottom bars |
| `--surface-raised` | `#161616` | inputs, keypad keys, pressed states |
| `--border` | `#262626` | hairlines, dividers |
| `--border-strong` | `#363636` | focused input, emphasized separators |
| `--fg` | `#fafafa` | primary text |
| `--fg-muted` | `#a8a8a8` | secondary text, labels |
| `--fg-subtle` | `#6e6e6e` | tertiary text, disabled |
| `--accent` | `#fafafa` | primary action fill |
| `--accent-fg` | `#000000` | primary action label |
| `--danger` | `#ed4956` | destructive actions only |

`--danger` is the sole chromatic escape. Appointment states stay monochrome and use
typography instead of hue:

- `CONFIRMED` — `--fg` with a check glyph
- `PENDING` — `--fg-muted` with a clock glyph
- `CANCELLED` / `NO_SHOW` — `--fg-subtle` with strikethrough (kapitel's U+0336 technique)

### Supporting rules

- `color-scheme: dark` on `:root` so the iOS keyboard, scrollbars, and native form
  controls render dark and match the app.
- `<meta name="theme-color" content="#000000">`.
- Telegram chrome pinned in the plugin: `setBackgroundColor('#000000')`,
  `setHeaderColor('#000000')`, `setBottomBarColor('#000000')`. The bottom-bar color is what
  Telegram paints in the strip around the iOS keyboard, so it must match the page or a
  light band appears above the keyboard.
- shadcn's CSS variables (`--background`, `--foreground`, `--primary`, …) are defined in
  terms of the tokens above so the primitives inherit the palette without per-component
  overrides.

The Telegram WebView hardening block from kapitel's `tailwind.css` is carried over
verbatim in intent: `touch-action: pan-x pan-y`, `overscroll-behavior: none`,
`-webkit-text-size-adjust: 100%`, `touch-action: manipulation` on interactive elements, and
`-webkit-touch-callout: none`.

### Splash — the mark, and the two places it runs

The loading screen is the Mavenote **M**, drawn as a white contour on black: the glyph
itself is filled `--color-bg`, so it disappears into the page, and only its outline is
`--color-fg`. It animates on kapitel's curve — a dot, a pop to readable size, a hold there,
then an acceleration past the viewer and out — looping every 2s.

Three decisions worth the words:

**The geometry is vector, not a bitmap.** `app/lib/splash.ts` holds the mark as a path
traced from the source artwork and checked against it pixel by pixel. Every edge is a true
vertical or a true 45° diagonal, which is why the coordinates are exact and why
`101.5 132.5` is not a rounding artefact — it is where two 45° lines genuinely cross. A test
asserts the property, so a well-meaning tidy-up of the numbers fails rather than quietly
skewing the mark.

**The mark is drawn on a canvas, not animated as an element.** Two earlier versions were
tried on device and both failed, in opposite directions, and the reason is worth keeping.

The first animated an SVG element's `width`, copying kapitel, which animates `font-size` and
says in a comment that it does so for crispness. That reasoning does not survive the change
of medium. Text is re-rasterised from glyphs every frame cheaply and the engine is built for
exactly that; a stroked SVG is not, and repainting an element thousands of pixels across
sixty times a second stutters visibly on a phone. Worth noting how that was missed: desktop
measurement said the technique was free — style and layout stayed flat at 0.012ms from 96px
to 7680px — because layout was never the cost. Raster was, and the measurement excluded it.

The second animated `transform: scale()` instead, which is smooth because the compositor does
it. But a compositor scales *one* rasterisation, so the mark is only ever as sharp as the size
it happened to be rasterised at, and past that it is a stretched bitmap. Raising that size
just moves the ceiling: the layer is rastered at device scale, so a 1920px mark on a 3× screen
is a 145MB texture. There is no setting of that dial that is both sharp and affordable.

Both are bitmap problems, and a canvas has neither. The surface is always exactly the size of
the screen, and each frame re-transforms and re-strokes the path into it, so the edges are
solved at device resolution at every scale — the way a glyph is. Verified: at the 90% stop,
where the mark is 5760px wide, the diagonals come back as clean hard lines. The per-frame cost
is a few dozen line segments clipped to the viewport, and it does not grow as the mark does.

The trade this accepts is that drawing is main-thread work, where a composited transform was
not. It is bounded work — far less than repainting a 5760px element — but if the main thread
stalls, the canvas holds its last frame rather than continuing. Both surfaces therefore draw
one frame synchronously before starting their loop, so a slow first `requestAnimationFrame`
during hydration shows the mark rather than nothing.

**It runs twice, in phase.** `app/spa-loading-template.html` is inlined into the initial HTML
and so covers the gap before the bundle boots; `AppSplash.vue` covers authentication. Nuxt
deletes the first the instant the second mounts, and starting the second at 0% would snap a
full-screen mark back to a 1.9px dot in one frame. So the boot copy stamps
`window.__mvSplashT0`, and `AppSplash` opens with a negative `animation-delay` equal to the
elapsed time modulo the loop.

`AppSplash` reads that in `setup`, not in `onMounted`, and the question it asks is "is the
boot element still in the DOM?" — the honest form of "is there a splash on screen that I am
taking over from?". Nuxt removes that element on `app:suspense:resolve`, and `setup` is the
last point unambiguously before it; reading later would make correctness depend on the order
of two lifecycle hooks. Verified in the browser on two loads: 616ms elapsed → `-614.3ms`
delay, mark picked up mid-zoom at 112px rather than restarting. On a later visit to `/` the
element is long gone, the phase is not adopted, and the animation simply begins.

Because the boot template cannot import anything, the path, the keyframes and the two
colours exist in it as copies. `tests/lib/splash.test.ts` pins each of them to
`app/lib/splash.ts` and to the palette in `main.css` — the same approach that keeps the three
locale files in step. It is also the one file in the app permitted to write literal hex,
since it is meant to paint before any stylesheet is guaranteed to have applied.

Reduced motion drops the zoom and leaves the mark at rest. The splash carries
`role="status"` and `auth.signingIn` as its label rather than visible text, which would only
be zoomed past.

---

## 9. Internationalization

`@nuxtjs/i18n` with `ru` (default), `uz`, `en`. Strategy `no_prefix` — the locale is a user
attribute, not a URL segment, since the app only ever runs inside Telegram.

Locale resolution order:

1. `language` field from the `client-login` response (backend's stored preference).
2. `initDataUnsafe.user.language_code`.
3. `ru`.

The active locale drives the `Accept-Language` header on every request, so backend-localized
messages come back in the right language.

Seed message files cover: every error code from §11 of the API doc, common actions
(book, cancel, reschedule, retry, close), onboarding and phone-verification copy, and
appointment status labels. Kapitel hardcodes Russian strings in components; this app does
not.

---

## 10. Keyboard-safe input kit

Ported from kapitel, where these were arrived at through on-device iteration:
`GlassNumericKeypad.vue`, `useKeyboardState`, `useKeyboardAwareFocus`, `useKeypadCaret`,
`usePhoneFormat`, and `captureUzPhone`.

The viewport meta must be carried over exactly, including the omission:

```
width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0,
user-scalable=no, viewport-fit=cover
```

`interactive-widget=resizes-content` is deliberately **absent** — it was tested on device
and made the layout jump on every field switch.

`docs/keyboard.md` records the reasoning behind each piece so it is not re-litigated:
why the numeric keypad uses `inputmode="none"` (no native keyboard means no keyboard-height
bounce), why the save bar uses `v-show` rather than opacity (nothing may render in the iOS
keyboard zone), and why the phone field avoids `tel` ↔ `text` type switching.

---

## 11. Operations

- **Dockerfile** — multi-stage `node:22-alpine`, `npm ci`, `nuxt build`, runtime stage
  serving `.output`. `ARG APP_VERSION` → `NUXT_PUBLIC_APP_VERSION`.
- **docker-compose.yml** — container port 3000, host port **3001** (kapitel holds 3000).
- **.github/workflows/deploy.yml** — mirrors kapitel's: SSH to the deploy host, pull,
  stamp `APP_VERSION` from the commit hash, `docker compose build --no-cache && up -d`.
  Deploy path `/app/frontend/mavenote-client`.
- **Dev port 4100** (`nuxt dev --port 4100`), since kapitel's dev server holds 4000.
- **`.env.example`**

  | Variable | Purpose |
  |---|---|
  | `NUXT_PUBLIC_API_BASE` | Backend base, e.g. `https://dev-drift.mavenote.com/api` |
  | `NUXT_PUBLIC_CLIENT_BOT` | Client bot username for deep links, no `@` |
  | `NUXT_PUBLIC_APP_VERSION` | Injected at build time |
  | `NUXT_PUBLIC_DEBUG_LOGS` | Gates verbose logging, off by default |

- **`vite.server.allowedHosts`** — `localhost`, `127.0.0.1`, `.trycloudflare.com`,
  `.mavenote.com`, matching kapitel's tunnel setup.
- **Route rules** — HTML `no-cache`, `/_nuxt/**` immutable for a year. Telegram's WebView
  caches aggressively; kapitel already fights this.

---

## 12. Testing

Vitest with `jsdom`. The scaffold ships tests for the pure logic seams, which is where
silent breakage lives:

| Target | Covers |
|---|---|
| `lib/wire.ts` | Both date/time wire shapes, 1-based array months, round-tripping |
| `types/api/errorCodes.ts` | Every documented code maps to an i18n key; unknown codes fall back |
| `middleware/onboarding.ts` | `resolveClientStage` across all four rules |
| `lib/asyncCache.ts` | `withReauthRetry` — retries once, gives up on persistent 401 |

Component tests come with the feature specs, not this one.

---

## 13. Improvements over kapitel

Recorded so the reasoning survives:

1. **Single Tailwind version**, configured in CSS. Removes the v3/v4 conflict.
2. **`wire.ts` boundary normalization** — array dates never reach a component.
3. **Typed error codes with i18n mapping** instead of displaying raw backend strings.
4. **Env-driven bot deeplink and API base.** Kapitel hardcodes both.
5. **i18n from day one.** Kapitel hardcodes Russian in components.
6. **Gated logging** via `lib/logger.ts` instead of unconditional `console.log`, which
   kapitel emits on every auth and API call including token values.
7. **Strict TypeScript** plus a `typecheck` script running `vue-tsc --noEmit`.
8. **No persistence plugin**, enforcing the no-cross-user-contamination policy structurally.
9. **Tests for pure seams from the start**, rather than retrofitted.
10. **A service can be booked more than once.** `selectedVariantIds` is a bag rather than
    a set: an id repeated *n* times is that variant booked *n* times, and the list goes to
    the slot search and the booking call verbatim. Two identical treatments in one visit is
    an ordinary thing to want, and neither app could express it before — the backend's
    catalog lookup is an `IN (:ids)` query and both booking paths compared its row count
    against the raw request, so `[12, 12]` came back `404 APPT_2_1` claiming the variant did
    not exist. Fixed on the server for the merchant path as well as this one; the cap is ten
    per variant (`CLNB_1_5`), mirrored here as `MAX_PER_VARIANT` so the stepper stops rather
    than letting the client build a booking the server will refuse at the last step.

    Quantity is adjusted in the **Selected** summary, not on the catalog rows. A stepper on
    each of sixty services is sixty controls asking to be used; the rows stay a plain
    add/remove, and the summary — which appears the moment anything is chosen — is where the
    repeat becomes discoverable. The one exception is a row with option sets, where the
    resolved combination already has an explicit Add button for the stepper to replace.

---

## 14. Out of scope

Booking flow UI, onboarding wizard UI, appointment list and detail UI, notifications and
the notification feed (explicitly out of scope in the backend doc), shop search or
discovery, map embedding (the shop card links out to a map app; `vue-yandex-maps` can be
added later if an inline pin is wanted), and payments.

---

## 15. Open items

- The GitHub remote for the new repo is not created; `git init` only.
- ~~The client bot username is not yet known.~~ **Resolved:** `mavenote_bot`
  (@mavenote_bot — "MAVENOTE - мои записи"). Set as the default in `.env.example`. The
  merchant app uses a different bot, `mavenote_master_bot`, and login signatures are
  validated against the *client* bot's token — so merchant `initData` will not authenticate
  here, by design.
- Terms acceptance is recorded but not enforced at booking time by the backend today. The
  onboarding spec should decide whether the client enforces it.
- **`/join` copy is placeholder-grade.** The screen is built (§7), but "8 digits — on their
  card, or just ask" is a guess at how salons will actually hand the code out. Revisit once
  the merchant side decides where the code is surfaced.

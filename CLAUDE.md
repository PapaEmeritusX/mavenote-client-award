# mavenote-client

Telegram Mini App for Mavenote clients (people booking appointments). The
merchant app is a separate repo, `kapitel`.

## Stack

Nuxt 4 SPA (`ssr: false`, `srcDir: app/`), Tailwind v4 CSS-first, shadcn-vue +
reka-ui, Pinia 4, `@telegram-apps/sdk-vue`, `@nuxtjs/i18n`, v-calendar 3,
Vitest.

## Commands

```bash
npm run dev        # port 4100
npm run build
npm run typecheck
npm run test:run
```

## Non-negotiables

- **No `tailwind.config.js`.** Tailwind v4 is configured in
  `app/assets/css/main.css`. Do not add `@nuxtjs/tailwindcss`.
- **One theme: pitch black, monochrome.** No light mode, no toggle, no reading
  Telegram `themeParams` for colors. `--danger` is the only chromatic token.
  Use semantic tokens (`bg-surface`, `text-fg-muted`), never literal hex.
- **No persisted user data.** Only the JWT, and only in a cookie. Never add
  `pinia-plugin-persistedstate` — it caused cross-user contamination in the
  merchant app.
- **Branch on `error.code`, never `error.message`.** Codes are stable; messages
  are backend-localized display text. See `app/types/api/errorCodes.ts`.
- **All dates pass through `app/lib/wire.ts`.** Availability responses use
  array dates (`[2026,7,25]`), appointments use ISO strings. Components must
  only ever see `CalendarDate` / `TimeOfDay`.
- **The shop id comes from the login response's `startParam`.** It is
  HMAC-verified. Never read `initDataUnsafe.start_param`.
- **Do not add `interactive-widget=resizes-content`** to the viewport meta. See
  `docs/keyboard.md`.
- **No new strings in components.** Add them to `i18n/locales/*.json` — all
  three files, or the locale test fails.
- **Never add `app.keepalive` to `nuxt.config.ts`.** It was copied from the
  merchant app and caused two Critical defects. Nuxt applies it as the KeepAlive
  default for *every* route, so cached pages never re-run `onMounted` (the splash
  stranded users on "Signing in…" forever after a silent 401 re-auth) and never
  run `onUnmounted` (the keypad panel and Telegram button handlers leaked across
  navigations). The config file carries a comment saying so.
- **`navigateTo()` inside route middleware must be `return`ed.** Nuxt takes an
  `inMiddleware` branch that returns a route descriptor instead of navigating, so
  calling it and discarding the result silently does nothing. This is why
  `handleAuthError()` returns its target rather than navigating itself.
- **The standalone server does not read `.env`.** That file only affects
  `nuxt dev` and `nuxt build`. At runtime `NUXT_PUBLIC_*` must come from the
  container environment — see `docker-compose.yml` and the guard in
  `.github/workflows/deploy.yml`. An unset `NUXT_PUBLIC_CLIENT_BOT` ships an app
  that cannot redirect anyone into Telegram.
- **The splash exists twice and must stay identical.**
  `app/spa-loading-template.html` is inlined into the initial HTML and cannot
  import anything, so the mark's path, the keyframes and the two colors are
  copies of `app/lib/splash.ts` and the palette. Change one, change both —
  `tests/lib/splash.test.ts` fails if you don't. It is also the one file allowed
  to write literal hex. See `docs/design.md` §8.
- **Regenerate `package-lock.json` on Node 22, never on a newer Node.** CI and
  the Dockerfile both run Node 22, which ships npm 10; npm 11 builds a
  different tree, and a lock it writes fails `npm ci` on 10 with
  `Missing: commander@15.0.0 from lock file` about packages that are plainly
  there — they are just nested where npm 10 does not look. `npm install` will
  not reveal it either, because it trusts an already-correct `node_modules`.
  From a newer Node, use `npx npm@10 install --package-lock-only` and check the
  diff is additive. `.nvmrc` is the single source of truth; the workflow reads
  it via `node-version-file`.

## Layout

```
app/
  lib/          wire.ts, clientStage.ts, shopCode.ts, asyncCache.ts,
                logger.ts, splash.ts, utils.ts
  types/api/    client.ts (DTOs + domain), errorCodes.ts
  composables/
    telegram/   useTelegram, back button, haptics, main button, contact
    client/     one composable per API area + normalize.ts + meCache.ts
    useApi.ts, useAppLocale.ts, and the keyboard kit
  stores/       auth.ts, client.ts
  middleware/   auth.global.ts, onboarding.ts
  pages/        join.vue is the only built screen; the rest are guarded
                placeholders awaiting their own specs
  spa-loading-template.html   the splash, before Vue exists
i18n/locales/   ru.json, uz.json, en.json
tests/          pure-logic specs
docs/           design.md (why everything is the way it is), keyboard.md
```

## State of the project

This is a **scaffold**. Auth, the API layer, i18n, theming, routing and the
keyboard kit are built and tested (94 tests). Only `/join` — entering a shop's
8-digit public code — is a real screen. Onboarding, phone verification, the
appointments list and the booking flow are deliberate placeholders, each
awaiting its own spec.

`docs/design.md` is the design record: what was decided and why, including the
improvements this app deliberately makes over the merchant app. Read it before
changing architecture.

**Known unverified:** no keyboard behaviour has been confirmed on real iOS
hardware. `docs/keyboard.md` explains what the kit prevents and why it looks
odd; treat an on-device pass as required before shipping any typing flow.

## Backend

`/Users/karim/IdeaProjects/DRIFT-BACKEND/docs/api/client-booking-api.md`.
Client endpoints live under `/api/v0/client/**` and return **raw JSON with no
envelope** — unlike the merchant endpoints, which wrap in `DriftResponse`.

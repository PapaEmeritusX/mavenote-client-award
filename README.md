# mavenote-client

Telegram Mini App for Mavenote **clients** — the people who book appointments.
The merchant-facing app lives in a separate repository (`kapitel`).

## Quick start

```bash
npm install
cp .env.example .env    # then set NUXT_PUBLIC_CLIENT_BOT
npm run dev             # http://localhost:4100
```

The app redirects to Telegram when opened in a plain browser. `/terms` and
`/privacy` are exempt, so use those to check styling outside Telegram. For a
real session, expose the dev server through a tunnel and point the bot's Mini
App URL at it.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server on port 4100 |
| `npm run build` | Production build |
| `npm run typecheck` | `vue-tsc` over the project |
| `npm run test` | Vitest in watch mode |
| `npm run test:run` | Vitest once |

## Environment

| Variable | Purpose |
|---|---|
| `NUXT_PUBLIC_API_BASE` | Backend base including `/api` |
| `NUXT_PUBLIC_CLIENT_BOT` | Client bot username, no `@` |
| `NUXT_PUBLIC_APP_VERSION` | Injected at build time |
| `NUXT_PUBLIC_DEBUG_LOGS` | Verbose logging, off by default |

## Where things are

- `app/lib/wire.ts` — the only place that knows the backend sends dates two
  different ways. Read it before touching any date handling.
- `app/types/api/errorCodes.ts` — branch on these, never on error messages.
- `docs/keyboard.md` — why the input handling looks the way it does.

## API

`/Users/karim/IdeaProjects/DRIFT-BACKEND/docs/api/client-booking-api.md`

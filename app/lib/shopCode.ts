/**
 * The 8-digit public shop code. Printed on a card, said aloud, typed by hand —
 * so parsing is deliberately forgiving about everything except the digits.
 */
export const SHOP_CODE_LENGTH = 8

/**
 * Canonicalize whatever the user typed, or null if it cannot be a shop code.
 * Spacing and punctuation are ignored; a leading zero is rejected because real
 * codes never start with one.
 */
export function normalizeShopCode(raw: string | null | undefined): string | null {
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length !== SHOP_CODE_LENGTH) return null
  if (digits.startsWith('0')) return null
  return digits
}

/**
 * Pull a shop code out of arbitrary pasted text.
 *
 * What a client actually pastes is rarely a bare code — it is a line from the
 * salon ("Наш код: 4821 3907"), a forwarded message, or something copied off a
 * card. Two passes, in order:
 *
 * 1. Strip every non-digit from the whole string. If exactly one code's worth of
 *    digits remains, that is the code — this catches "4821 3907", "4821-3907"
 *    and "Code: 48213907", where the code is the only numeric content.
 * 2. Otherwise scan for a *maximal* run of exactly 8 digits. This is what
 *    separates the code from a phone number sitting in the same message: a
 *    12-digit run is not a code and must never be truncated into one.
 *
 * Returns null rather than guessing when neither pass finds one.
 */
export function parsePastedCode(raw: string | null | undefined): string | null {
  if (!raw) return null

  const whole = normalizeShopCode(raw)
  if (whole) return whole

  for (const run of raw.match(/\d+/g) ?? []) {
    const candidate = normalizeShopCode(run)
    if (candidate) return candidate
  }

  return null
}

/** The externalId form, accepted by the API wherever a `shopRef` is taken. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Query keys Telegram may carry the deep-link payload under. */
const DEEP_LINK_KEYS = ['startapp', 'startattach', 'start']

/**
 * Resolve a shop reference from something scanned or pasted whole.
 *
 * The merchant's printed QR encodes a Telegram deep link, and — contrary to what
 * this app's own scaffold assumed — its payload is normally the **8-digit public
 * code**, not the UUID:
 *
 *   https://t.me/<bot>/app?startapp=shop_72086687
 *
 * The UUID form is the fallback for a shop with no public code. Both are valid
 * `shopRef` values, so nothing here needs to convert between them — the backend
 * resolves either. That is why this returns the token as found rather than
 * normalising to one shape.
 *
 * Also accepts the web link masters copy and sometimes print themselves, and a
 * bare code however it was spaced.
 *
 * Strict on purpose: unlike `parsePastedCode`, it does not hunt for digits
 * inside prose. A scan is structured input, so a near-miss should fail rather
 * than resolve to something plausible-but-wrong.
 */
export function parseShopRef(raw: string | null | undefined): string | null {
  if (!raw) return null
  const text = raw.trim()
  if (!text) return null

  let token: string | null = null

  try {
    const url = new URL(text)
    for (const key of DEEP_LINK_KEYS) {
      const value = url.searchParams.get(key)
      if (value) {
        token = value
        break
      }
    }
    if (!token) {
      // Web-link form: the reference is the last meaningful path segment.
      const segments = url.pathname.split('/').filter(Boolean)
      token = segments[segments.length - 1] ?? null
    }
  } catch {
    // Not a URL — treat the whole string as the reference.
    token = text
  }

  if (!token) return null

  const withoutPrefix = token.replace(/^shop_/i, '')
  if (UUID.test(withoutPrefix)) return withoutPrefix

  return normalizeShopCode(withoutPrefix)
}

/** Display form: "48213907" → "4821 3907". Safe on partial input. */
export function formatShopCode(code: string): string {
  return code.replace(/(\d{4})(?=\d)/g, '$1 ')
}

/**
 * The canonical Telegram deep link for a shop reference:
 *
 *   https://t.me/<bot>/app?startapp=shop_<shopRef>
 *
 * `shopRef` is passed through verbatim — the backend resolves either the
 * 8-digit code or the UUID, so nothing here converts between them (see
 * `parseShopRef`). The bot's leading `@` is dropped, matching the other link
 * builders in this app.
 */
export function telegramAppLink(bot: string, shopRef: string): string {
  return `https://t.me/${bot.replace(/^@/, '')}/app?startapp=shop_${shopRef}`
}

/**
 * `app.mavenote.com/<shopRef>` is the web form of the deep link — the link a
 * master copies out of the browser and re-shares, or a QR that resolves to a
 * plain URL. When someone opens it in an ordinary browser we bounce them into
 * Telegram, where the Mini App actually lives.
 *
 * Given a request pathname and the configured bot, return the Telegram link to
 * redirect to, or null when the path is not a bare shop reference — in which
 * case the request must fall through to the SPA untouched. Only single-segment
 * root paths are considered, so `/join`, `/_nuxt/*`, `/shop/<uuid>` and the
 * like are never mistaken for a code.
 */
export function shopRedirectTarget(pathname: string, bot: string): string | null {
  if (!bot) return null

  const match = /^\/([^/]+)\/?$/.exec(pathname)
  if (!match) return null

  let segment: string
  try {
    segment = decodeURIComponent(match[1]!)
  } catch {
    // A malformed percent-encoding is not a shop code — let the SPA have it.
    return null
  }

  const shopRef = parseShopRef(segment)
  if (!shopRef) return null

  return telegramAppLink(bot, shopRef)
}

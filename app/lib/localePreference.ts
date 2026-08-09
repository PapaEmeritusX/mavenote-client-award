import { normalizeLocale, type SupportedLocale } from '~/composables/useAppLocale'

/**
 * Remembering the language the client picked.
 *
 * This is the one piece of user data besides the JWT that the app keeps, and
 * that needs justifying against the rule in CLAUDE.md. The rule exists because
 * the merchant app persisted state that outlived the user it belonged to and
 * leaked between accounts on a shared device.
 *
 * So the preference is stored **with the client it belongs to** and is only
 * honoured when that id still matches whoever is now signed in. A second
 * Telegram account opening the app on the same phone does not inherit the
 * first one's language — it falls back to their own Telegram language, exactly
 * as if nothing had been stored. That is the contamination the rule guards
 * against, closed at the point of reading rather than trusted not to happen.
 *
 * It lives client-side only because the API has no endpoint to store a
 * language against the account — `language` is read-only on `/client/me`.
 * When one exists this should become a write to the server, since the backend
 * is what localizes notification text at send time.
 */
export interface StoredLocale {
  /** `clientGlobalId` of the client who chose it. */
  id: string
  locale: SupportedLocale
}

/**
 * Parse whatever came back from the cookie. Deliberately total: a cookie is
 * attacker-editable and survives deploys, so every field is re-validated and
 * anything unrecognized is treated as absent rather than trusted.
 */
export function parseStoredLocale(raw: unknown): StoredLocale | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const locale = normalizeLocale(typeof value.locale === 'string' ? value.locale : null)
  if (!locale) return null
  if (typeof value.id !== 'string' || value.id.length === 0) return null
  return { id: value.id, locale }
}

/**
 * The remembered language, but only for the client who chose it.
 *
 * Returns null when nobody is signed in yet, when the stored id belongs to
 * someone else, or when there is nothing stored — all of which mean "fall back
 * to what the server or Telegram says".
 */
export function storedLocaleFor(
  raw: unknown,
  clientGlobalId: string | null | undefined,
): SupportedLocale | null {
  if (!clientGlobalId) return null
  const stored = parseStoredLocale(raw)
  return stored && stored.id === clientGlobalId ? stored.locale : null
}

/**
 * Which language to show, in priority order: what this client chose, else what
 * the server has on their account, else leave the current one — which the
 * locale plugin has already set from Telegram.
 */
export function resolveLocale(
  raw: unknown,
  clientGlobalId: string | null | undefined,
  serverLanguage: string | null | undefined,
): SupportedLocale | null {
  return storedLocaleFor(raw, clientGlobalId) ?? normalizeLocale(serverLanguage)
}

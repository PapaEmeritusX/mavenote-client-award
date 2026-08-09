import { getWebApp, versionAtLeast } from '~/composables/telegram/useTelegram'

export type ContactRequestResult =
  | { status: 'sent'; payload: string }
  | { status: 'cancelled' }
  | { status: 'unsupported' }

/** requestContact landed in Bot API 6.9. */
const MIN_VERSION = '6.9'

/** Telegram sometimes never invokes the callback; do not hang forever. */
const TIMEOUT_MS = 120_000

export function botVerifyLink(bot: string): string {
  return `https://t.me/${bot.replace(/^@/, '')}?start=verify_phone`
}

/**
 * Asks Telegram for the user's contact and returns the RAW signed payload
 * string — "contact=…&auth_date=…&hash=…" — which is what
 * POST /v0/client/phone/verify validates. The parsed object is useless to the
 * backend because the signature covers the encoded form.
 *
 * Never rejects. A decline is a normal outcome, not an error.
 */
export function requestContactPayload(): Promise<ContactRequestResult> {
  const webapp = getWebApp()

  if (!webapp?.requestContact) return Promise.resolve({ status: 'unsupported' })

  const supported =
    webapp.isVersionAtLeast?.(MIN_VERSION) ??
    versionAtLeast(webapp.version ?? '0.0', MIN_VERSION)
  if (!supported) return Promise.resolve({ status: 'unsupported' })

  return new Promise<ContactRequestResult>((resolve) => {
    let settled = false
    const settle = (result: ContactRequestResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const timer = setTimeout(() => settle({ status: 'cancelled' }), TIMEOUT_MS)

    try {
      webapp.requestContact!((shared, response) => {
        if (!shared) return settle({ status: 'cancelled' })

        // Older clients hand back the raw string; newer ones wrap it.
        const payload = typeof response === 'string' ? response : response?.response
        if (!payload) return settle({ status: 'cancelled' })

        settle({ status: 'sent', payload })
      })
    } catch {
      settle({ status: 'unsupported' })
    }
  })
}

export interface PollPhoneVerifiedOpts {
  intervalMs?: number
  timeoutMs?: number
}

/**
 * Bot-chat fallback. The user shares their contact inside the bot chat, so the
 * Mini App only learns about it by asking. Resolves true on the first response
 * with phoneVerified, false once the deadline passes.
 */
export async function pollPhoneVerified(
  getMe: () => Promise<{ success: boolean; data?: { phoneVerified: boolean } }>,
  { intervalMs = 3000, timeoutMs = 180_000 }: PollPhoneVerifiedOpts = {},
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const r = await getMe()
    if (r.success && r.data?.phoneVerified) return true
    await new Promise((res) => setTimeout(res, intervalMs))
  }
  return false
}

export function useTelegramContact() {
  const config = useRuntimeConfig()
  return {
    requestContactPayload,
    pollPhoneVerified,
    verifyInBotUrl: () => botVerifyLink(config.public.clientBot as string),
  }
}

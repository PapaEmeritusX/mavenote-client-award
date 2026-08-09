import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { requestContactPayload, botVerifyLink, pollPhoneVerified } from '~/composables/telegram/useTelegramContact'

const RAW = 'contact=%7B%22phone_number%22%3A%22998901234567%22%7D&auth_date=1753000000&hash=abc123'

function stubWebApp(overrides: Record<string, unknown> = {}) {
  ;(window as unknown as { Telegram?: unknown }).Telegram = {
    WebApp: {
      version: '7.0',
      isVersionAtLeast: (v: string) => v === '6.9' || v === '7.0',
      ...overrides,
    },
  }
}

describe('requestContactPayload', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    delete (window as unknown as { Telegram?: unknown }).Telegram
  })

  it('reports unsupported when there is no WebApp at all', async () => {
    delete (window as unknown as { Telegram?: unknown }).Telegram
    await expect(requestContactPayload()).resolves.toEqual({ status: 'unsupported' })
  })

  it('reports unsupported when the client predates Bot API 6.9', async () => {
    stubWebApp({ version: '6.7', isVersionAtLeast: () => false, requestContact: vi.fn() })
    await expect(requestContactPayload()).resolves.toEqual({ status: 'unsupported' })
  })

  it('reports unsupported when requestContact is missing', async () => {
    stubWebApp()
    await expect(requestContactPayload()).resolves.toEqual({ status: 'unsupported' })
  })

  it('extracts the raw payload from the object callback form', async () => {
    stubWebApp({
      requestContact: (cb: (shared: boolean, r?: unknown) => void) =>
        cb(true, { status: 'sent', response: RAW }),
    })
    await expect(requestContactPayload()).resolves.toEqual({ status: 'sent', payload: RAW })
  })

  it('accepts the bare-string callback form used by older clients', async () => {
    stubWebApp({
      requestContact: (cb: (shared: boolean, r?: unknown) => void) => cb(true, RAW),
    })
    await expect(requestContactPayload()).resolves.toEqual({ status: 'sent', payload: RAW })
  })

  it('reports cancelled when the user declines', async () => {
    stubWebApp({
      requestContact: (cb: (shared: boolean, r?: unknown) => void) => cb(false),
    })
    await expect(requestContactPayload()).resolves.toEqual({ status: 'cancelled' })
  })

  it('reports cancelled when shared is true but no payload came back', async () => {
    stubWebApp({
      requestContact: (cb: (shared: boolean, r?: unknown) => void) =>
        cb(true, { status: 'sent' }),
    })
    await expect(requestContactPayload()).resolves.toEqual({ status: 'cancelled' })
  })

  it('ignores a second callback invocation', async () => {
    stubWebApp({
      requestContact: (cb: (shared: boolean, r?: unknown) => void) => {
        cb(true, { status: 'sent', response: RAW })
        cb(false)
      },
    })
    await expect(requestContactPayload()).resolves.toEqual({ status: 'sent', payload: RAW })
  })

  it('resolves cancelled if Telegram never calls back', async () => {
    stubWebApp({ requestContact: () => {} })
    const promise = requestContactPayload()
    vi.advanceTimersByTime(120_000)
    await expect(promise).resolves.toEqual({ status: 'cancelled' })
  })

  it('reports unsupported when requestContact throws', async () => {
    stubWebApp({
      requestContact: () => {
        throw new Error('nope')
      },
    })
    await expect(requestContactPayload()).resolves.toEqual({ status: 'unsupported' })
  })
})

describe('botVerifyLink', () => {
  it('builds the bot deep link', () => {
    expect(botVerifyLink('mavenote_client_bot')).toBe(
      'https://t.me/mavenote_client_bot?start=verify_phone',
    )
  })

  it('tolerates a leading @', () => {
    expect(botVerifyLink('@mavenote_client_bot')).toBe(
      'https://t.me/mavenote_client_bot?start=verify_phone',
    )
  })
})

describe('pollPhoneVerified', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves true as soon as a poll reports verification', async () => {
    const getMe = vi.fn()
      .mockResolvedValueOnce({ success: true, data: { phoneVerified: false } })
      .mockResolvedValueOnce({ success: true, data: { phoneVerified: false } })
      .mockResolvedValueOnce({ success: true, data: { phoneVerified: true } })

    const promise = pollPhoneVerified(getMe, { intervalMs: 1000, timeoutMs: 60_000 })
    await vi.advanceTimersByTimeAsync(2000)

    await expect(promise).resolves.toBe(true)
    expect(getMe).toHaveBeenCalledTimes(3)
  })

  it('keeps polling through failed responses', async () => {
    const getMe = vi.fn()
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValueOnce({ success: true, data: { phoneVerified: true } })

    const promise = pollPhoneVerified(getMe, { intervalMs: 1000, timeoutMs: 60_000 })
    await vi.advanceTimersByTimeAsync(1000)

    await expect(promise).resolves.toBe(true)
  })

  it('resolves false once the timeout elapses', async () => {
    const getMe = vi.fn().mockResolvedValue({ success: true, data: { phoneVerified: false } })

    const promise = pollPhoneVerified(getMe, { intervalMs: 1000, timeoutMs: 3000 })
    await vi.advanceTimersByTimeAsync(5000)

    await expect(promise).resolves.toBe(false)
  })
})

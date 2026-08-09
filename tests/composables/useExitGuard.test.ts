import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { confirmExit, closeApp } from '~/composables/useExitGuard'

function stubWebApp(overrides: Record<string, unknown> = {}) {
  ;(window as unknown as { Telegram?: unknown }).Telegram = { WebApp: { ...overrides } }
}

describe('confirmExit', () => {
  afterEach(() => {
    delete (window as unknown as { Telegram?: unknown }).Telegram
  })

  it('confirms only on the explicit leave button', async () => {
    stubWebApp({
      showPopup: (_p: unknown, cb: (id: string | null) => void) => cb('leave'),
    })
    await expect(confirmExit('m', 't')).resolves.toBe(true)
  })

  it('stays put when the popup is dismissed without a button', async () => {
    // showPopup reports null when closed without pressing anything — that is a
    // dismissal, not a confirmation.
    stubWebApp({
      showPopup: (_p: unknown, cb: (id: string | null) => void) => cb(null),
    })
    await expect(confirmExit('m', 't')).resolves.toBe(false)
  })

  it('stays put on the cancel button', async () => {
    stubWebApp({
      showPopup: (_p: unknown, cb: (id: string | null) => void) => cb('cancel'),
    })
    await expect(confirmExit('m', 't')).resolves.toBe(false)
  })

  it('falls back to showConfirm, which reports a boolean not an id', async () => {
    stubWebApp({
      showConfirm: (_m: string, cb: (ok: boolean) => void) => cb(true),
    })
    await expect(confirmExit('m', 't')).resolves.toBe(true)
  })

  it('treats a falsy showConfirm answer as staying', async () => {
    stubWebApp({
      showConfirm: (_m: string, cb: (ok: boolean) => void) => cb(false),
    })
    await expect(confirmExit('m', 't')).resolves.toBe(false)
  })

  it('closes without asking on a client too old for either method', async () => {
    // Nothing to ask with: the user asked to leave, so honour it rather than
    // trapping them.
    stubWebApp({})
    await expect(confirmExit('m', 't')).resolves.toBe(true)
  })

  it('stays put when showPopup throws', async () => {
    stubWebApp({
      showPopup: () => {
        throw new Error('unsupported')
      },
    })
    await expect(confirmExit('m', 't')).resolves.toBe(false)
  })
})

describe('closeApp', () => {
  beforeEach(() => {
    delete (window as unknown as { Telegram?: unknown }).Telegram
  })

  it('stands down the native confirmation before closing', async () => {
    const order: string[] = []
    stubWebApp({
      disableClosingConfirmation: () => order.push('disable'),
      close: () => order.push('close'),
    })
    closeApp()
    // Otherwise a user who just confirmed our popup could be asked again by
    // Telegram's own dialog.
    expect(order).toEqual(['disable', 'close'])
  })

  it('still closes on a client without the 6.2 methods', () => {
    const close = vi.fn()
    stubWebApp({ close })
    closeApp()
    expect(close).toHaveBeenCalledOnce()
  })
})

import { describe, it, expect } from 'vitest'
import { versionAtLeast, isMobilePlatform } from '~/composables/telegram/useTelegram'

describe('versionAtLeast', () => {
  it('accepts an equal version', () => {
    expect(versionAtLeast('6.9', '6.9')).toBe(true)
  })

  it('accepts a newer major', () => {
    expect(versionAtLeast('8.0', '6.9')).toBe(true)
  })

  it('rejects an older minor', () => {
    expect(versionAtLeast('6.7', '6.9')).toBe(false)
  })

  it('compares minors numerically, not lexically', () => {
    // "6.10" < "6.9" as strings, but 10 > 9 as numbers.
    expect(versionAtLeast('6.10', '6.9')).toBe(true)
  })

  it('treats a missing component as zero', () => {
    expect(versionAtLeast('7', '7.0')).toBe(true)
    expect(versionAtLeast('7', '7.1')).toBe(false)
  })
})

/**
 * The mobile/desktop split decides whether the app takes the whole screen, and
 * it is read in two places — the plugin that sizes the viewport and the drag
 * handle. It used to be an inline array in both, which is how `android_x` came
 * to be missing from one of them.
 */
describe('isMobilePlatform', () => {
  it('recognizes every phone client, including the alternative Android build', () => {
    expect(isMobilePlatform('android')).toBe(true)
    expect(isMobilePlatform('android_x')).toBe(true)
    expect(isMobilePlatform('ios')).toBe(true)
  })

  it('treats every desktop client as desktop', () => {
    for (const platform of ['tdesktop', 'macos', 'unigram']) {
      expect(isMobilePlatform(platform), platform).toBe(false)
    }
  })

  /**
   * Telegram Web reports the same platform on a phone and on a laptop, so it
   * cannot be told apart here — and sizing a laptop window as a phone is the
   * more visible way to be wrong.
   */
  it('treats Telegram Web as desktop, on any device', () => {
    expect(isMobilePlatform('weba')).toBe(false)
    expect(isMobilePlatform('webk')).toBe(false)
  })

  it('treats an unknown or missing platform as desktop', () => {
    expect(isMobilePlatform('unknown')).toBe(false)
    expect(isMobilePlatform(null)).toBe(false)
    expect(isMobilePlatform(undefined)).toBe(false)
  })
})

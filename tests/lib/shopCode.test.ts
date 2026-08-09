import { describe, it, expect } from 'vitest'
import {
  normalizeShopCode,
  formatShopCode,
  parsePastedCode,
  parseShopRef,
  telegramAppLink,
  shopRedirectTarget,
  SHOP_CODE_LENGTH,
} from '~/lib/shopCode'

describe('normalizeShopCode', () => {
  it('accepts a bare 8-digit code', () => {
    expect(normalizeShopCode('48213907')).toBe('48213907')
  })

  it('ignores whatever spacing or punctuation the user typed', () => {
    expect(normalizeShopCode('4821 3907')).toBe('48213907')
    expect(normalizeShopCode('4821-3907')).toBe('48213907')
    expect(normalizeShopCode('  4821  3907  ')).toBe('48213907')
  })

  it('rejects a code of the wrong length', () => {
    expect(normalizeShopCode('4821390')).toBeNull()
    expect(normalizeShopCode('482139077')).toBeNull()
  })

  it('rejects a leading zero', () => {
    // Real codes never start with 0, so a dropped leading zero cannot silently
    // turn one valid code into a different valid code.
    expect(normalizeShopCode('04821390')).toBeNull()
  })

  it('rejects non-numeric input', () => {
    expect(normalizeShopCode('abcdefgh')).toBeNull()
  })

  it('rejects empty and missing input', () => {
    expect(normalizeShopCode('')).toBeNull()
    expect(normalizeShopCode(null)).toBeNull()
    expect(normalizeShopCode(undefined)).toBeNull()
  })
})

describe('formatShopCode', () => {
  it('groups a full code in fours', () => {
    expect(formatShopCode('48213907')).toBe('4821 3907')
  })

  it('leaves a partial code ungrouped until it needs a break', () => {
    expect(formatShopCode('482')).toBe('482')
    expect(formatShopCode('4821')).toBe('4821')
    expect(formatShopCode('48213')).toBe('4821 3')
  })

  it('handles an empty string', () => {
    expect(formatShopCode('')).toBe('')
  })
})

describe('SHOP_CODE_LENGTH', () => {
  it('is 8', () => {
    expect(SHOP_CODE_LENGTH).toBe(8)
  })
})

describe('parsePastedCode', () => {
  it('accepts a bare code', () => {
    expect(parsePastedCode('48213907')).toBe('48213907')
  })

  it('accepts a code the user grouped or hyphenated', () => {
    expect(parsePastedCode('4821 3907')).toBe('48213907')
    expect(parsePastedCode('4821-3907')).toBe('48213907')
  })

  it('pulls the code out of surrounding text', () => {
    // What actually gets pasted is a message from the salon, not a bare code.
    expect(parsePastedCode('Наш код: 4821 3907, ждём вас!')).toBe('48213907')
    expect(parsePastedCode('Salon code 48213907')).toBe('48213907')
  })

  it('picks the 8-digit run when other numbers are present', () => {
    expect(parsePastedCode('тел 998901234567, код 48213907')).toBe('48213907')
  })

  it('rejects a leading zero, consistent with normalizeShopCode', () => {
    expect(parsePastedCode('04821390')).toBeNull()
  })

  it('rejects text with no 8-digit code', () => {
    expect(parsePastedCode('позвоните нам')).toBeNull()
    expect(parsePastedCode('1234')).toBeNull()
    expect(parsePastedCode('998901234567')).toBeNull()
  })

  it('handles empty and missing input', () => {
    expect(parsePastedCode('')).toBeNull()
    expect(parsePastedCode(null)).toBeNull()
    expect(parsePastedCode(undefined)).toBeNull()
  })

  it('trims surrounding whitespace and newlines', () => {
    expect(parsePastedCode('\n  4821 3907 \n')).toBe('48213907')
  })
})

describe('parseShopRef', () => {
  it('reads the deep link the merchant QR actually encodes', () => {
    // Production emits shop_<8-digit code>; the UUID form is the fallback.
    expect(parseShopRef('https://t.me/PatientNotifierBot/app?startapp=shop_72086687')).toBe('72086687')
  })

  it('reads the UUID fallback for a shop with no public code', () => {
    const uuid = '11111111-2222-3333-4444-555555555555'
    expect(parseShopRef(`https://t.me/anybot/app?startapp=shop_${uuid}`)).toBe(uuid)
  })

  it('does not care which bot the link names', () => {
    expect(parseShopRef('https://t.me/MavenoteBot/app?startapp=shop_48213907')).toBe('48213907')
  })

  it('accepts startattach and start as well as startapp', () => {
    expect(parseShopRef('https://t.me/b/app?startattach=shop_48213907')).toBe('48213907')
    expect(parseShopRef('https://t.me/b?start=shop_48213907')).toBe('48213907')
  })

  it('falls back to the last path segment for the web link', () => {
    // The QR never encodes this, but masters copy and re-share it.
    expect(parseShopRef('https://app.mavenote.com/72086687')).toBe('72086687')
    expect(parseShopRef('https://app.mavenote.com/72086687/')).toBe('72086687')
  })

  it('accepts a bare code, however the user spaced it', () => {
    expect(parseShopRef('72086687')).toBe('72086687')
    expect(parseShopRef(' 7208 6687 ')).toBe('72086687')
    expect(parseShopRef('7208-6687')).toBe('72086687')
  })

  it('is case-insensitive about the shop_ prefix', () => {
    expect(parseShopRef('https://t.me/b/app?startapp=SHOP_48213907')).toBe('48213907')
  })

  it('rejects a link with no shop reference in it', () => {
    expect(parseShopRef('https://t.me/somebot/app')).toBeNull()
    expect(parseShopRef('https://example.com/')).toBeNull()
  })

  it('rejects arbitrary text and empty input', () => {
    expect(parseShopRef('scan me')).toBeNull()
    expect(parseShopRef('')).toBeNull()
    expect(parseShopRef(null)).toBeNull()
  })

  it('rejects a number that is not a shop code', () => {
    // A phone number is not a shop, even though it is all digits.
    expect(parseShopRef('998901234567')).toBeNull()
    expect(parseShopRef('https://app.mavenote.com/998901234567')).toBeNull()
  })
})

describe('telegramAppLink', () => {
  it('builds the deep link for a public code', () => {
    expect(telegramAppLink('mavenote_bot', '19064167')).toBe(
      'https://t.me/mavenote_bot/app?startapp=shop_19064167',
    )
  })

  it('builds the deep link for a UUID', () => {
    const uuid = '11111111-2222-3333-4444-555555555555'
    expect(telegramAppLink('mavenote_bot', uuid)).toBe(
      `https://t.me/mavenote_bot/app?startapp=shop_${uuid}`,
    )
  })

  it('drops a leading @ on the bot, like the other link builders', () => {
    expect(telegramAppLink('@mavenote_bot', '19064167')).toBe(
      'https://t.me/mavenote_bot/app?startapp=shop_19064167',
    )
  })
})

describe('shopRedirectTarget', () => {
  const BOT = 'mavenote_bot'

  it('redirects a bare public-code path into Telegram', () => {
    // The example from the task: app.mavenote.com/19064167
    expect(shopRedirectTarget('/19064167', BOT)).toBe(
      'https://t.me/mavenote_bot/app?startapp=shop_19064167',
    )
  })

  it('tolerates a trailing slash', () => {
    expect(shopRedirectTarget('/19064167/', BOT)).toBe(
      'https://t.me/mavenote_bot/app?startapp=shop_19064167',
    )
  })

  it('redirects the UUID form too', () => {
    const uuid = '11111111-2222-3333-4444-555555555555'
    expect(shopRedirectTarget(`/${uuid}`, BOT)).toBe(
      `https://t.me/mavenote_bot/app?startapp=shop_${uuid}`,
    )
  })

  it('accepts a shop_-prefixed segment and does not double it', () => {
    expect(shopRedirectTarget('/shop_19064167', BOT)).toBe(
      'https://t.me/mavenote_bot/app?startapp=shop_19064167',
    )
  })

  it('leaves real SPA routes alone', () => {
    // Every guarded page and public path must fall through untouched.
    for (const path of ['/', '/join', '/onboarding', '/verify-phone', '/appointments', '/terms', '/privacy', '/auth-error']) {
      expect(shopRedirectTarget(path, BOT)).toBeNull()
    }
  })

  it('leaves the in-Telegram booking route and assets alone', () => {
    // /shop/<uuid> is the SPA screen; nested and asset paths are never a code.
    expect(shopRedirectTarget('/shop/11111111-2222-3333-4444-555555555555', BOT)).toBeNull()
    expect(shopRedirectTarget('/_nuxt/entry.js', BOT)).toBeNull()
    expect(shopRedirectTarget('/favicon.ico', BOT)).toBeNull()
    expect(shopRedirectTarget('/robots.txt', BOT)).toBeNull()
  })

  it('does not treat a phone number as a shop code', () => {
    expect(shopRedirectTarget('/998901234567', BOT)).toBeNull()
  })

  it('falls through when the bot is not configured', () => {
    // Without NUXT_PUBLIC_CLIENT_BOT there is nowhere to send them; the SPA
    // then surfaces its own "cannot redirect" error.
    expect(shopRedirectTarget('/19064167', '')).toBeNull()
  })

  it('survives a malformed percent-encoding rather than throwing', () => {
    expect(shopRedirectTarget('/%E0%A4%A', BOT)).toBeNull()
  })
})

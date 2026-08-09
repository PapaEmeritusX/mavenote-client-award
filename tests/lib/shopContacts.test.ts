import { describe, it, expect } from 'vitest'
import {
  normalizeHandle,
  shopContactTags,
  telHref,
  twoGisUrl,
  websiteHref,
  websiteLabel,
  yandexMapsUrl,
} from '~/lib/shopContacts'
import type { ShopCard } from '~/types/api/client'

/** Amir Temur Square, Tashkent. Real coordinates, so a swap is recognisable. */
const TASHKENT = { latitude: '41.3111', longitude: '69.2797', streetAddress: null, city: 'Ташкент' }

const SHOP: Pick<
  ShopCard,
  'location' | 'phoneNumber' | 'telegram' | 'instagram' | 'websiteLink'
> = {
  location: TASHKENT,
  phoneNumber: '998946942999',
  telegram: '@thenamelessghoul',
  instagram: '@pardayevkarim',
  websiteLink: null,
}

describe('normalizeHandle', () => {
  it('strips the leading @', () => {
    expect(normalizeHandle('@thenamelessghoul')).toBe('thenamelessghoul')
  })

  it('accepts a bare handle unchanged', () => {
    expect(normalizeHandle('thenamelessghoul')).toBe('thenamelessghoul')
  })

  it('is idempotent', () => {
    expect(normalizeHandle(normalizeHandle('@karim'))).toBe('karim')
  })

  it('pulls the handle out of a pasted profile URL', () => {
    expect(normalizeHandle('https://t.me/thenamelessghoul')).toBe('thenamelessghoul')
    expect(normalizeHandle('t.me/@karim')).toBe('karim')
    expect(normalizeHandle('https://www.instagram.com/pardayevkarim/')).toBe('pardayevkarim')
  })

  /**
   * A master who types their phone number into the Telegram field, or a whole
   * sentence, must not produce a chip linking to a profile that does not exist.
   */
  it('rejects anything that is not a plausible handle', () => {
    expect(normalizeHandle('+998 94 694 29 99')).toBeNull()
    expect(normalizeHandle('пишите в телеграм')).toBeNull()
    expect(normalizeHandle('  ')).toBeNull()
    expect(normalizeHandle(null)).toBeNull()
    expect(normalizeHandle(undefined)).toBeNull()
  })
})

describe('telHref', () => {
  it('re-pluses a bare digit string', () => {
    expect(telHref('998946942999')).toBe('tel:+998946942999')
  })

  it('keeps a number that already has punctuation', () => {
    expect(telHref('+998 (94) 694-29-99')).toBe('tel:+998946942999')
  })

  it('rejects a number too short to dial', () => {
    expect(telHref('12345')).toBeNull()
    expect(telHref('')).toBeNull()
    expect(telHref(null)).toBeNull()
  })
})

describe('websiteHref', () => {
  it('adds a scheme when the master typed none', () => {
    expect(websiteHref('salon.uz')).toBe('https://salon.uz/')
  })

  it('leaves an explicit scheme alone', () => {
    expect(websiteHref('http://salon.uz/prices')).toBe('http://salon.uz/prices')
  })

  it('rejects blank and unparseable values', () => {
    expect(websiteHref('   ')).toBeNull()
    expect(websiteHref(null)).toBeNull()
  })

  it('reads back as a bare hostname', () => {
    expect(websiteLabel('https://www.salon.uz/prices')).toBe('salon.uz')
  })
})

describe('yandexMapsUrl', () => {
  /**
   * The bug this whole file exists to prevent. Yandex takes lon,lat — the
   * reverse of the API's field order — and a swap does not error, it just opens
   * the map in the Barents Sea.
   */
  it('puts the longitude before the latitude in every coordinate parameter', () => {
    const url = new URL(yandexMapsUrl(TASHKENT)!)
    expect(url.searchParams.get('ll')).toBe('69.2797,41.3111')
    expect(url.searchParams.get('pt')).toBe('69.2797,41.3111')
    expect(url.searchParams.get('whatshere[point]')).toBe('69.2797,41.3111')
  })

  it('asks for the dark map', () => {
    expect(new URL(yandexMapsUrl(TASHKENT)!).searchParams.get('theme')).toBe('dark')
  })

  it('percent-encodes the bracketed parameter and the comma', () => {
    const url = yandexMapsUrl(TASHKENT)!
    expect(url).toContain('whatshere%5Bpoint%5D=69.2797%2C41.3111')
    expect(url).not.toContain('[')
  })

  it('points at the Uzbek map and follows the app locale', () => {
    expect(yandexMapsUrl(TASHKENT, 'uz')).toContain('https://yandex.uz/maps/?')
    expect(new URL(yandexMapsUrl(TASHKENT, 'uz')!).searchParams.get('lang')).toBe('uz')
    expect(new URL(yandexMapsUrl(TASHKENT)!).searchParams.get('lang')).toBe('ru')
  })

  it('yields nothing without a usable pair of coordinates', () => {
    expect(yandexMapsUrl(null)).toBeNull()
    expect(yandexMapsUrl({ ...TASHKENT, latitude: null })).toBeNull()
    expect(yandexMapsUrl({ ...TASHKENT, longitude: '' })).toBeNull()
    expect(yandexMapsUrl({ ...TASHKENT, latitude: 'нет' })).toBeNull()
  })

  /** A swapped pair that survives Number() must still be refused. */
  it('rejects an out-of-range latitude', () => {
    expect(yandexMapsUrl({ ...TASHKENT, latitude: '69.2797', longitude: '41.3111' })).not.toBeNull()
    expect(yandexMapsUrl({ ...TASHKENT, latitude: '169.2797' })).toBeNull()
    expect(yandexMapsUrl({ ...TASHKENT, longitude: '269.2797' })).toBeNull()
  })
})

describe('twoGisUrl', () => {
  /**
   * Same trap as Yandex, and 2GIS exposes it: `/geo/69.2797,41.3111` redirects
   * to `/tashkent/geo/70030076171122914/…` — a resolved object — while the
   * swapped pair redirects to a URL carrying no object id at all.
   */
  it('puts the longitude first', () => {
    expect(twoGisUrl(TASHKENT)).toBe('https://2gis.uz/geo/69.2797,41.3111')
  })

  /** No city slug: 2GIS picks the city, so a salon outside Tashkent still works. */
  it('names no city', () => {
    expect(twoGisUrl(TASHKENT)).not.toContain('tashkent')
  })

  it('yields nothing without a usable pair of coordinates', () => {
    expect(twoGisUrl(null)).toBeNull()
    expect(twoGisUrl({ ...TASHKENT, longitude: null })).toBeNull()
    expect(twoGisUrl({ ...TASHKENT, latitude: '169.2797' })).toBeNull()
  })
})

describe('shopContactTags', () => {
  it('lists location first, then the ways to reach the salon', () => {
    expect(shopContactTags({ ...SHOP, websiteLink: 'salon.uz' }).map((tag) => tag.kind)).toEqual([
      'location',
      'phone',
      'telegram',
      'instagram',
      'website',
    ])
  })

  it('builds each link from the raw field', () => {
    const byKind = Object.fromEntries(shopContactTags(SHOP).map((tag) => [tag.kind, tag]))
    expect(byKind.telegram!.url).toBe('https://t.me/thenamelessghoul')
    expect(byKind.instagram!.url).toBe('https://www.instagram.com/pardayevkarim')
    expect(byKind.phone!.url).toBe('tel:+998946942999')
  })

  it('labels the handles with their @ and the location with its city', () => {
    const byKind = Object.fromEntries(shopContactTags(SHOP).map((tag) => [tag.kind, tag]))
    expect(byKind.telegram!.label).toBe('@thenamelessghoul')
    expect(byKind.instagram!.label).toBe('@pardayevkarim')
    expect(byKind.location!.label).toBe('Ташкент')
    // The number is formatted by the component, which owns the phone library.
    expect(byKind.phone!.label).toBeNull()
  })

  it('falls back to a translated label when the shop gave no city', () => {
    const [location] = shopContactTags({ ...SHOP, location: { ...TASHKENT, city: '  ' } })
    expect(location!.label).toBeNull()
  })

  it('drops every field the shop left empty', () => {
    expect(
      shopContactTags({
        location: null,
        phoneNumber: null,
        telegram: null,
        instagram: null,
        websiteLink: null,
      }),
    ).toEqual([])
  })

  it('keeps the fields that are present when others are missing', () => {
    const tags = shopContactTags({ ...SHOP, location: null, telegram: null })
    expect(tags.map((tag) => tag.kind)).toEqual(['phone', 'instagram'])
  })
})

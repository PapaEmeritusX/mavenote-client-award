import type { ShopCard, ShopLocation } from '~/types/api/client'

/**
 * The shop card's contact fields, turned into openable links.
 *
 * Every one of them is free text a master typed into their own settings, so
 * none of it can be trusted to arrive in one shape: the handle fields come as
 * "@name", "name" or a pasted profile URL, the phone as bare digits with no
 * "+", and the website with or without a scheme. Normalizing here — rather than
 * in the template — is what keeps the component a list of chips and makes each
 * of these rules testable on its own.
 *
 * A field that cannot be made into a working link yields null and its chip is
 * simply not rendered. A dead chip is worse than a missing one.
 */

export type ShopContactKind = 'location' | 'phone' | 'telegram' | 'instagram' | 'website'

export interface ShopContactTag {
  kind: ShopContactKind
  /** Absolute and scheme-bearing. Ready to hand to Telegram's openers as-is. */
  url: string
  /**
   * What the chip reads. Shop data, never translated — a handle, a number, a
   * city. Null when the shop gave us nothing to show, and the component falls
   * back to a translated word.
   */
  label: string | null
}

/**
 * "@thenamelessghoul", "thenamelessghoul" and "https://t.me/thenamelessghoul"
 * are all the same account. Masters use all three.
 *
 * Returns null rather than a best guess when what is left is not a plausible
 * handle: a phone number typed into the Telegram field, or a sentence, would
 * otherwise become a link to a profile that does not exist.
 */
export function normalizeHandle(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null

  const fromUrl = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|instagram\.com)\/(@?[A-Za-z0-9._]+)\/?$/i,
  )
  const handle = (fromUrl?.[1] ?? trimmed).replace(/^@+/, '')

  return /^[A-Za-z0-9._]{1,64}$/.test(handle) ? handle : null
}

/**
 * `tel:` wants E.164. The backend stores the number the way the master typed
 * it — "998946942999" in practice, with no "+" — so the digits are re-plussed
 * here rather than assumed.
 */
export function telHref(raw: string | null | undefined): string | null {
  const digits = raw?.replace(/\D/g, '') ?? ''
  // Shortest national numbers in service are 7 digits; below that it is a typo.
  return digits.length >= 7 ? `tel:+${digits}` : null
}

/** A master who types "salon.uz" means "https://salon.uz", not a relative path. */
export function websiteHref(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    return new URL(withScheme).href
  } catch {
    return null
  }
}

/** "https://www.salon.uz/prices" reads as "salon.uz" on a chip. */
export function websiteLabel(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, '')
  } catch {
    return href
  }
}

/**
 * The shop's coordinates as **[longitude, latitude]** — Yandex's `LngLat`, and
 * the order both the embedded map and every maps URL want.
 *
 * The API sends them the other way round, as strings, and either can be null or
 * unparseable. Getting the order wrong does not throw: a latitude of 69 is a
 * perfectly good longitude, so the map just draws the Barents Sea. This is the
 * single place the swap is performed, so there is one thing to get right and
 * one thing to test.
 */
export function shopLngLat(location: ShopLocation | null | undefined): [number, number] | null {
  if (!location?.latitude || !location?.longitude) return null

  const lat = Number(location.latitude)
  const lon = Number(location.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

  return [lon, lat]
}

/**
 * A pin on Yandex Maps, in dark mode.
 *
 * This is the link *out* — the way to get directions, hand off to the Yandex
 * app, or share the place. The map the client actually looks at is drawn inside
 * the app by `ShopMapPanel.vue`; this is the button underneath it.
 *
 * **Longitude comes first.** Every Yandex coordinate parameter — `ll`, `pt`,
 * `whatshere[point]` — is lon,lat, which is the reverse of how the API sends
 * them and of how everyone says them aloud. Getting it backwards does not
 * error: a latitude of 69 is a valid longitude, so the map silently opens
 * somewhere in the Barents Sea, and a swapped pair whose first value exceeds 90
 * is rejected outright and falls back to Yandex's own default centre. Both
 * failures look like "the map just opened wrong" rather than like a bug, which
 * is why `tests/lib/shopContacts.test.ts` pins a real Tashkent pair.
 *
 * `whatshere[point]` rather than `pt` alone: `pt` drops a bare marker, while
 * `whatshere` makes Yandex reverse-geocode the spot and caption it with its own
 * name for the place. `pt` and `ll` are kept alongside so the pin still draws
 * and the map is centred on it if the `whatshere` card is dismissed.
 *
 * `theme=dark` is undocumented but real and server-side: it renders
 * `<body class="… _theme_dark">` with dark tiles, and any valid value also
 * turns off Yandex's follow-the-system-preference behaviour. It is a
 * best-effort nicety, not a guarantee — on iOS the link is opened externally
 * and Yandex's own AASA claims `/maps/`, so a user with the Yandex Maps or Navi
 * app installed is handed to the app, which themes itself from its own setting
 * and ignores this. It costs one parameter and is exactly right for everyone
 * without the app, who would otherwise get a white page out of a black one.
 */
export function yandexMapsUrl(
  location: ShopLocation | null | undefined,
  lang: string = 'ru',
): string | null {
  const lngLat = shopLngLat(location)
  if (!lngLat) return null

  const point = `${lngLat[0]},${lngLat[1]}`
  const params = new URLSearchParams({
    ll: point,
    z: '17',
    pt: point,
    'whatshere[point]': point,
    'whatshere[zoom]': '17',
    theme: 'dark',
    lang,
  })
  // yandex.uz, not .ru or .com: this app's users are in Uzbekistan, and the
  // .uz map answers the same parameters with local labelling.
  return `https://yandex.uz/maps/?${params}`
}

/**
 * The same point on 2GIS — the other map everyone here actually has installed.
 *
 * No city slug: `/geo/{lon},{lat}` with none redirects to the right one on its
 * own, which matters because a salon can be in Samarkand as easily as Tashkent
 * and nothing in the shop card gives us a slug to use.
 *
 * **Longitude first here too**, and 2GIS makes the swap visible in a way Yandex
 * does not. `/geo/69.2797,41.3111` redirects to
 * `/tashkent/geo/70030076171122914/69.2797,41.3111` — it resolved the point to a
 * real 2GIS object. The swapped pair redirects to a URL with no object id at
 * all: nothing was found there.
 *
 * No dark-mode parameter exists for the 2GIS web map, so this one is a plain
 * link out.
 */
export function twoGisUrl(location: ShopLocation | null | undefined): string | null {
  const lngLat = shopLngLat(location)
  return lngLat ? `https://2gis.uz/geo/${lngLat[0]},${lngLat[1]}` : null
}

/**
 * The chips, in the order they are shown: where the salon is, then the three
 * ways to reach it, then its site. Location leads because it is the one thing
 * the booking flow itself cannot tell you.
 */
export function shopContactTags(
  shop: Pick<ShopCard, 'location' | 'phoneNumber' | 'telegram' | 'instagram' | 'websiteLink'>,
  lang: string = 'ru',
): ShopContactTag[] {
  const tags: ShopContactTag[] = []

  const map = yandexMapsUrl(shop.location, lang)
  if (map) {
    // The city, not the street address: addresses here run to six comma-separated
    // parts and would wrap the chip to three lines. Yandex captions the pin with
    // the full address once it opens.
    tags.push({ kind: 'location', url: map, label: shop.location?.city?.trim() || null })
  }

  const tel = telHref(shop.phoneNumber)
  if (tel) tags.push({ kind: 'phone', url: tel, label: null })

  const telegram = normalizeHandle(shop.telegram)
  if (telegram) {
    tags.push({ kind: 'telegram', url: `https://t.me/${telegram}`, label: `@${telegram}` })
  }

  const instagram = normalizeHandle(shop.instagram)
  if (instagram) {
    tags.push({
      kind: 'instagram',
      url: `https://www.instagram.com/${instagram}`,
      label: `@${instagram}`,
    })
  }

  const website = websiteHref(shop.websiteLink)
  if (website) tags.push({ kind: 'website', url: website, label: websiteLabel(website) })

  return tags
}

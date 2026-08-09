import { AsYouType, parsePhoneNumber, validatePhoneNumberLength } from 'libphonenumber-js'

/**
 * Format a stored phone number (E.164 like "+12025551234") for display.
 * Returns international format (e.g. "+1 202 555 1234").
 * Falls back to the raw value if parsing fails.
 */
export function formatPhoneForDisplay(raw: string | undefined | null): string {
  if (!raw) return ''
  // Ensure the value has a "+" prefix for parsing
  const normalized = raw.startsWith('+') ? raw : '+' + raw.replace(/\D/g, '')
  try {
    const phone = parsePhoneNumber(normalized)
    return phone.formatInternational()
  } catch {
    return raw
  }
}

/**
 * Format phone digits as-you-type. Expects input WITHOUT the leading "+".
 * Returns formatted string WITHOUT the leading "+" (the "+" is rendered separately in the UI).
 * If the number would be too long, truncates digits to the last valid length.
 *
 * Example: "1202555" → "1 202 555"
 */
export function formatPhoneInput(value: string): string {
  if (!value) return ''
  let digits = value.replace(/\D/g, '')
  if (!digits) return ''

  // Prevent exceeding valid phone number length
  const validation = validatePhoneNumberLength('+' + digits)
  if (validation === 'TOO_LONG') {
    // Remove digits from the end until it's no longer TOO_LONG
    while (digits.length > 1 && validatePhoneNumberLength('+' + digits) === 'TOO_LONG') {
      digits = digits.slice(0, -1)
    }
  }

  const formatter = new AsYouType()
  const formatted = formatter.input('+' + digits)
  return formatted.startsWith('+') ? formatted.slice(1).trimStart() : formatted
}

/**
 * Detect the country code (e.g. "UZ", "US") from phone input digits (without leading "+").
 */
export function getPhoneCountry(value: string): string | undefined {
  if (!value) return undefined
  const digits = value.replace(/\D/g, '')
  if (!digits) return undefined
  const formatter = new AsYouType()
  formatter.input('+' + digits)
  return formatter.getCountry()
}

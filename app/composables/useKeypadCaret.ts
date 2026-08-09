import { ref, computed } from 'vue'

/**
 * Positionable fake caret for the GlassNumericKeypad display fields.
 *
 * The keypad fields are non-focusable display <div>s (deliberately — a focusable
 * input lets iOS keep a native keyboard alive behind the keypad and auto-scroll
 * the page; see the glass-numeric-keypad memory). A non-focusable element has no
 * native caret or text selection, so a "place the cursor where I tapped" cursor
 * has to be built by hand. This composable is that machinery, shared by every
 * keypad integration so the behaviour is identical everywhere.
 *
 * Model: the caret index is tracked in RAW-DIGIT space (0..raw.length), NOT in
 * formatted-character space. Formatting (spaces, country grouping, currency, …)
 * is a pure function of the raw digits, so a raw-space caret stays valid across
 * every re-format. Insert/backspace operate at the caret; tapping the field maps
 * the tapped pixel → formatted offset → raw-digit index via DOM Range geometry
 * (no dependency on caretRangeFromPoint, whose Telegram-WebView support is
 * uncertain). Rendering splits the formatted string into `pre` | caret | `post`.
 */

export interface KeypadCaretOptions {
  /** Formats raw digits into the displayed string (e.g. capPhone, formatPhoneInput). */
  format: (rawDigits: string) => string
  /** Hard cap on raw digit count. Inserts past it are ignored. */
  maxDigits?: number
}

/** Count ASCII digits in a string. */
function countDigits(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 48 && c <= 57) n++
  }
  return n
}

const isDigitCode = (c: number) => c >= 48 && c <= 57

/**
 * Character offset in `formatted` immediately AFTER the `rawIndex`-th raw digit.
 * rawIndex 0 → 0 (before everything). Trailing separators after the last counted
 * digit fall into `post`, which reads naturally ("998 90|" keeps the caret tight
 * against the last typed digit).
 */
function formattedCaretPos(formatted: string, rawIndex: number): number {
  if (rawIndex <= 0) return 0
  let digits = 0
  for (let i = 0; i < formatted.length; i++) {
    if (isDigitCode(formatted.charCodeAt(i))) {
      digits++
      if (digits === rawIndex) return i + 1
    }
  }
  return formatted.length
}

/**
 * Map a viewport X coordinate within `fieldEl` to a raw-digit caret index.
 * Walks the field's text nodes (the `pre`/`post` spans; the caret span is empty),
 * measures every character box with a Range, picks the character boundary nearest
 * to clientX, then converts that formatted offset to a raw-digit count. n is tiny
 * (≤ ~19 chars) so the per-character measurement is cheap. Returns null if there's
 * no text (caller treats that as caret-at-start).
 */
export function caretIndexFromPoint(fieldEl: HTMLElement, clientX: number): number | null {
  const textNodes: Text[] = []
  const walker = document.createTreeWalker(fieldEl, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const t = node as Text
    if (t.data.length) textNodes.push(t)
  }
  if (!textNodes.length) return null

  const fullText = textNodes.map((t) => t.data).join('')

  let bestBoundary = 0
  let bestDist = Infinity
  const consider = (x: number, boundary: number) => {
    const d = Math.abs(clientX - x)
    if (d < bestDist) {
      bestDist = d
      bestBoundary = boundary
    }
  }

  let globalBase = 0
  for (const t of textNodes) {
    const L = t.data.length
    for (let i = 0; i < L; i++) {
      const r = document.createRange()
      r.setStart(t, i)
      r.setEnd(t, i + 1)
      const rect = r.getBoundingClientRect()
      // Consider BOTH edges of every character. Relying on left(i+1) === right(i)
      // would break at the pre|caret|post seam, where the caret span puts a small
      // gap between the two text nodes; measuring each char's right edge directly
      // (and dropping the old fullLen-1 special case) makes the hit-test seam-proof.
      consider(rect.left, globalBase + i) // boundary before char i
      consider(rect.right, globalBase + i + 1) // boundary after char i
    }
    globalBase += L
  }

  return countDigits(fullText.slice(0, bestBoundary))
}

/**
 * Keep the fake caret visible inside an overflow-hidden field by nudging
 * scrollLeft — the equivalent of a native input auto-scrolling to follow the
 * cursor. Call in nextTick after the value/caret changes.
 */
export function scrollCaretIntoView(fieldEl: HTMLElement | null) {
  if (!fieldEl) return
  const caretEl = fieldEl.querySelector('.kp-caret') as HTMLElement | null
  if (!caretEl) return
  const field = fieldEl.getBoundingClientRect()
  const caret = caretEl.getBoundingClientRect()
  const pad = 12
  if (caret.right > field.right - pad) {
    fieldEl.scrollLeft += caret.right - (field.right - pad)
  } else if (caret.left < field.left + pad) {
    fieldEl.scrollLeft -= field.left + pad - caret.left
  }
}

export function useKeypadCaret(opts: KeypadCaretOptions) {
  const max = opts.maxDigits ?? Infinity

  /** Digits only, no separators. The single source of truth. */
  const raw = ref('')
  /** Caret position in raw-digit space: 0..raw.length. */
  const caret = ref(0)

  const formatted = computed(() => opts.format(raw.value))
  const caretCharPos = computed(() => formattedCaretPos(formatted.value, caret.value))
  const pre = computed(() => formatted.value.slice(0, caretCharPos.value))
  const post = computed(() => formatted.value.slice(caretCharPos.value))
  const isEmpty = computed(() => raw.value.length === 0)

  function clampCaret() {
    if (caret.value < 0) caret.value = 0
    if (caret.value > raw.value.length) caret.value = raw.value.length
  }

  /**
   * Re-derive raw from the digits the formatter actually keeps. Formatters can
   * DROP digits (libphonenumber trims a TOO_LONG number from the end) or rewrite
   * them; if raw kept the dropped digits, the caret math (which counts digits in
   * the formatted string) would drift. Reconciling after every mutation keeps
   * raw, caret, and `formatted` mutually consistent no matter what format() does.
   */
  function reconcile() {
    const kept = formatted.value.replace(/\D/g, '')
    if (kept !== raw.value) raw.value = kept
    clampCaret()
  }

  /** Seed the buffer (e.g. when opening a field that already has a value). */
  function setRaw(input: string, putCaretAtEnd = true) {
    raw.value = (input || '').replace(/\D/g, '').slice(0, max)
    if (putCaretAtEnd) caret.value = raw.value.length
    reconcile()
  }

  /** Insert a digit at the caret (the heart of mid-string editing). */
  function insert(digit: string) {
    const d = digit.replace(/\D/g, '')
    if (!d) return
    if (raw.value.length >= max) return
    const i = caret.value
    raw.value = raw.value.slice(0, i) + d.charAt(0) + raw.value.slice(i)
    caret.value = i + 1
    reconcile()
  }

  /** Delete the digit immediately before the caret. */
  function backspace() {
    const i = caret.value
    if (i <= 0) return
    raw.value = raw.value.slice(0, i - 1) + raw.value.slice(i)
    caret.value = i - 1
    reconcile()
  }

  function caretToEnd() {
    caret.value = raw.value.length
  }

  /** Tap-to-position. Falls back to end-of-value when the point can't be mapped. */
  function setCaretFromPoint(fieldEl: HTMLElement | null, clientX: number) {
    if (!fieldEl) {
      caretToEnd()
      return
    }
    const idx = caretIndexFromPoint(fieldEl, clientX)
    caret.value = idx == null ? raw.value.length : Math.min(idx, raw.value.length)
  }

  return {
    raw,
    caret,
    formatted,
    caretCharPos,
    pre,
    post,
    isEmpty,
    setRaw,
    insert,
    backspace,
    caretToEnd,
    setCaretFromPoint,
  }
}

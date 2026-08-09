<script setup lang="ts">
import { onBeforeRouteLeave } from 'vue-router'
import { ScanQrCode, ClipboardPaste } from 'lucide-vue-next'
import { registerSwipeBackHandler } from '~/lib/swipeNav'
import { useShopApi } from '~/composables/client/useShopApi'
import {
  normalizeShopCode,
  formatShopCode,
  parsePastedCode,
  parseShopRef,
  SHOP_CODE_LENGTH,
} from '~/lib/shopCode'
import { getWebApp } from '~/composables/telegram/useTelegram'
import { i18nKeyForCode } from '~/types/api/errorCodes'

definePageMeta({ middleware: 'onboarding' })

const { t } = useI18n()
const { getShop } = useShopApi()

const digits = ref('')
const error = ref<string | null>(null)
const submitting = ref(false)

/** The keypad types into this element, which is a display div, not an input. */
const fieldRef = ref<HTMLElement | null>(null)
const keypadTarget = ref<HTMLElement | null>(null)

const display = computed(() => formatShopCode(digits.value))
const complete = computed(() => normalizeShopCode(digits.value) !== null)

function openKeypad() {
  keypadTarget.value = fieldRef.value
}

function onKey(d: string) {
  if (digits.value.length >= SHOP_CODE_LENGTH) return
  digits.value += d
  error.value = null
}

function onBackspace() {
  digits.value = digits.value.slice(0, -1)
  error.value = null
}

/**
 * Apply pasted text, wherever it came from. Silent about *how* the code was
 * found — "Наш код: 4821 3907" and a bare "48213907" behave identically.
 */
function applyPasted(text: string | null): boolean {
  // A whole deep link or web link resolves first; only then fall back to
  // hunting for digits inside prose.
  const code = parseShopRef(text) ?? parsePastedCode(text)
  if (!code) {
    error.value = 'join.pasteNothing'
    return false
  }
  digits.value = code
  error.value = null
  return true
}

/**
 * Telegram's clipboard bridge. Documented restriction:
 *
 *   "this method can be called only for Mini Apps launched from the attachment
 *    menu and only in response to a user interaction"
 *
 * This app launches from `t.me/<bot>/app`, NOT the attachment menu, so in
 * practice this never fires for us — it is kept only so the button still works
 * if the app is ever added to the attachment menu. It is deliberately the
 * SECOND attempt: see the ordering note in pasteFromClipboard().
 *
 * Bounded by a timeout because Telegram may never invoke the callback at all
 * when access is denied.
 */
function readViaTelegram(): Promise<string | null> {
  const webapp = getWebApp()
  if (!webapp?.readTextFromClipboard) return Promise.resolve(null)

  return new Promise((resolve) => {
    let settled = false
    const done = (value: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => done(null), 3000)
    try {
      webapp.readTextFromClipboard!((text) => done(text || null))
    } catch {
      done(null)
    }
  })
}

const pasting = ref(false)

/**
 * ORDER IS LOAD-BEARING. `navigator.clipboard.readText()` must be reached
 * synchronously from the click, because iOS only shows its native "Paste"
 * confirmation while the user-gesture context is alive. Awaiting anything first
 * — as an earlier version did with the Telegram bridge — discards that context
 * and iOS silently refuses, which looks exactly like the button doing nothing.
 */
async function pasteFromClipboard() {
  if (pasting.value) return
  pasting.value = true

  // Started before any await, so the gesture still counts.
  let text: string | null = null
  try {
    text = (await navigator.clipboard?.readText()) || null
  } catch {
    // Denied, or unavailable in this WebView.
  }

  if (!text) text = await readViaTelegram()

  pasting.value = false

  // applyPasted() sets its own message when the text holds no code. The only
  // case left is no text at all — clipboard access refused.
  if (!text) error.value = 'join.pasteNothing'
  else applyPasted(text)
}

/**
 * Physical paste — desktop Telegram and any browser with a keyboard. The field
 * is a non-focusable div (that is what suppresses the native keyboard), so it
 * can never receive a paste event itself; the listener has to sit on the
 * document.
 */
function onDocumentPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text') ?? null
  if (!text) return
  if (applyPasted(text)) event.preventDefault()
}

onMounted(() => document.addEventListener('paste', onDocumentPaste))
onUnmounted(() => document.removeEventListener('paste', onDocumentPaste))

const scanning = ref(false)

/** Tears down whatever the open scanner installed. Safe to call repeatedly. */
let stopScan: (() => void) | null = null

function endScan() {
  scanning.value = false
  stopScan?.()
  stopScan = null
}

/**
 * Scan the salon's QR code.
 *
 * Three things the API forces on the caller:
 *
 *  - The callback fires on *every* frame the scanner reads a code, not once per
 *    scan. Without `handled` this would call getShop and navigate repeatedly off
 *    one physical code. Returning `true` is what closes the popup.
 *  - An unreadable payload deliberately keeps the scanner open, since the user
 *    is most likely pointed at the wrong code and the popup has its own way out.
 *    Only a resolvable reference closes it.
 *  - Leaving the scanner any other way is reported only by `scanQrPopupClosed`,
 *    and only on Bot API 7.7+. Below that there is NO signal at all, which is
 *    why this function is re-entrant rather than trusting `scanning` to be
 *    accurate — see the teardown at the top.
 *
 * Camera denial is indistinguishable from dismissal — Telegram documents no
 * error channel and `scanQrPopupClosed` carries no parameters — so there is
 * nothing to report and the typed field simply stays available.
 */
function scanQr() {
  const webapp = getWebApp()
  if (!webapp?.showScanQrPopup) return

  // Re-entrant on purpose. On a client below 7.7 a user who closed the scanner
  // themselves leaves `scanning` stuck true, and an early `if (scanning) return`
  // then made the button dead for the rest of the page's life — the scanner
  // could be opened exactly once. Tearing down first means a second tap always
  // reopens it.
  endScan()
  scanning.value = true
  error.value = null
  let handled = false

  /**
   * Swipe back to leave the camera.
   *
   * Only reaches us where the webview still sees touches — Telegram Desktop,
   * and Android builds that render the scanner in-page. On iOS it is a native
   * overlay above the webview, so the swipe is the platform's own and we simply
   * hear the result through `scanQrPopupClosed` below. Returning true keeps the
   * gesture from also navigating the page underneath.
   */
  const unregisterSwipe = registerSwipeBackHandler(() => {
    if (!scanning.value) return false
    try {
      webapp.closeScanQrPopup?.()
    } catch {
      /* pre-6.4 */
    }
    endScan()
    return true
  })

  const onClosed = () => endScan()
  webapp.onEvent?.('scanQrPopupClosed', onClosed)

  stopScan = () => {
    unregisterSwipe()
    webapp.offEvent?.('scanQrPopupClosed', onClosed)
  }

  try {
    webapp.showScanQrPopup({ text: t('join.scanHint') }, (text) => {
      if (handled) return true

      // NOT named `ref`. Nuxt's auto-import scanner is not scope-aware: any
      // declaration of an identifier anywhere in the file marks it as
      // user-provided, and it then withholds that one import from the whole
      // module. Naming this `ref` cost `import { ref } from 'vue'` — while
      // computed/onMounted/onUnmounted were still injected — so every `ref()`
      // at module scope threw "Can't find variable: ref" the moment this page
      // rendered. See tests/lint/autoImportShadowing.test.ts.
      const scanned = parseShopRef(text)
      if (!scanned) {
        // Wrong code in frame — keep looking rather than closing on them.
        error.value = 'join.scanFailed'
        return false
      }

      handled = true
      endScan()
      digits.value = normalizeShopCode(scanned) ?? ''
      error.value = null
      // A UUID cannot be typed into the digit field, so resolve it directly.
      void submitRef(scanned)
      return true
    })
  } catch {
    endScan()
  }
}

// Leaving the page with the scanner open must not strand the swipe handler on
// the stack, where it would swallow the next back gesture on another screen.
onUnmounted(endScan)

/** Bot API 6.4+; hidden rather than shown broken on older clients. */
const canScan = computed(() => {
  const webapp = getWebApp()
  return Boolean(webapp?.showScanQrPopup) && (webapp?.isVersionAtLeast?.('6.4') ?? false)
})

async function submit() {
  const code = normalizeShopCode(digits.value)
  if (!code) return
  await submitRef(code)
}

/**
 * Resolve any shopRef — a typed 8-digit code or a UUID lifted out of a scanned
 * deep link. The backend accepts either, so neither needs converting.
 */
async function submitRef(shopRef: string) {
  if (submitting.value) return

  submitting.value = true
  error.value = null
  const result = await getShop(shopRef)
  submitting.value = false

  if (result.success) {
    // Navigate by canonical UUID so every downstream route sees one form.
    // onBeforeRouteLeave (below) closes the keypad and waits out its leave
    // transition before this navigation is allowed to proceed.
    await navigateTo(`/shop/${result.data.shopExternalId}`, { replace: true })
    return
  }

  // A wrong code and a deactivated shop both return 404 CLNB_1_1 — by design,
  // so probing reveals nothing. Show the same message for both.
  error.value =
    result.error.code === 'CLNB_1_1' ? 'join.notFound' : i18nKeyForCode(result.error.code)
}

/**
 * Closes the keypad before any navigation away from this page is allowed to
 * proceed — covers every way to leave (submit() above, the "Мои записи"
 * link, the Telegram/browser back button), not just the submit() path.
 *
 * Two distinct problems, addressed together:
 *
 * 1. Tapping "Мои записи" (or going back) while the keypad is open never ran
 *    submit()'s close logic at all — keypadTarget was never nulled before
 *    the page unmounted. Verified by reading the code path, no timing
 *    involved: there was simply no close-before-leave hook for any exit
 *    other than a successful submit.
 * 2. Even on the submit() path, a single nextTick() (the original fix here)
 *    only waits for the vdom patch that STARTS the keypad's leave transition
 *    (applies the leave-from/leave-active classes) — Vue's actual class-swap
 *    that drives the CSS transition is scheduled via requestAnimationFrame,
 *    decoupled from the reactivity flush nextTick() drains, so nextTick()
 *    does not guarantee the transition has progressed, let alone finished,
 *    before this page is torn down.
 *
 * Point 2 could NOT be conclusively confirmed live: testing surfaced what
 * looked like a permanently stuck `.glass-keypad` panel on the destination
 * page, but the test tab's `document.visibilityState` was permanently
 * "hidden" (confirmed: a bare requestAnimationFrame callback never fired in
 * 45s in that tab), which freezes Vue's rAF-driven transition machinery
 * regardless of app correctness — so that specific observation isn't
 * reliable evidence. The wait below is kept on the strength of point 2's
 * reasoning alone; re-verify in a real foregrounded browser if this ever
 * looks suspect.
 */
onBeforeRouteLeave(async () => {
  if (!keypadTarget.value) return
  keypadTarget.value = null
  await new Promise((resolve) => setTimeout(resolve, 260))
})
</script>

<template>
  <section class="screen-center flex flex-col items-center justify-center gap-6">
    <header class="text-center">
      <h1 class="text-lg font-medium text-fg">{{ t('join.title') }}</h1>
      <p class="mt-1 text-sm text-fg-muted">{{ t('join.hint') }}</p>
    </header>

    <!-- .kp-field marks this as keypad-driven; see docs/keyboard.md -->
    <div class="kp-field w-full max-w-xs">
      <div
        ref="fieldRef"
        class="rounded-lg border border-border bg-surface-raised px-4 py-4
               text-center font-mono text-2xl tracking-[0.3em] text-fg"
        :class="{ 'border-danger': error }"
        inputmode="none"
        @pointerup="openKeypad"
      >
        {{ display || '—' }}
      </div>
      <p v-if="error" class="mt-2 text-center text-sm text-danger">{{ t(error) }}</p>

      <!--
        An explicit affordance rather than long-press-to-paste: the field is a
        non-focusable div, and main.css sets -webkit-touch-callout: none
        globally, so iOS offers no paste bubble here at all.
      -->
      <!--
        Icon + label, not label alone. Scanning is the fast path here — a client
        holding the salon's card should not have to read two similar-looking
        text links to find it — and the QR glyph is recognised long before the
        word is. The underline lives on the label span so hovering does not draw
        a line under the icon too.
      -->
      <div class="mt-3 flex items-center justify-center gap-4">
        <!-- Hidden rather than shown broken on a client below Bot API 6.4. -->
        <button
          v-if="canScan"
          type="button"
          class="group inline-flex items-center gap-1.5 text-sm text-fg-subtle disabled:opacity-50"
          :disabled="submitting"
          @click="scanQr"
        >
          <!--
            ScanQrCode, not QrCode: the framing brackets say "point the camera at
            one", where a bare QR glyph reads as "here is your own code".
          -->
          <ScanQrCode :size="16" aria-hidden="true" />
          <span class="underline-offset-4 [@media(hover:hover)and(pointer:fine)]:group-hover:underline">
            {{ t('join.scan') }}
          </span>
        </button>
        <button
          type="button"
          class="group inline-flex items-center gap-1.5 text-sm text-fg-subtle disabled:opacity-50"
          :disabled="pasting"
          @click="pasteFromClipboard"
        >
          <ClipboardPaste :size="16" aria-hidden="true" />
          <span class="underline-offset-4 [@media(hover:hover)and(pointer:fine)]:group-hover:underline">
            {{ t('join.paste') }}
          </span>
        </button>
      </div>

    </div>

    <Button class="w-full max-w-xs" :disabled="!complete || submitting" @click="submit">
      {{ t('join.submit') }}
    </Button>

    <!--
      The same outline slab the appointments screen uses for "new booking", and
      for the same reason: black fill, full-contrast border. As a subtle
      underlined link it was the quietest thing on a screen whose only other
      exit is entering a code you may not have, so the way back to existing
      bookings read as a footnote. `border-fg` over the variant's own
      `border-border`, which is too dim against the pitch black to carry an
      action on its own.
    -->
    <Button
      variant="outline"
      class="w-full max-w-xs border-fg"
      @click="navigateTo('/appointments')"
    >
      {{ t('join.myBookings') }}
    </Button>

    <GlassNumericKeypad
      :target="keypadTarget"
      :focus-target="false"
      @key="onKey"
      @backspace="onBackspace"
      @done="submit"
      @dismiss="keypadTarget = null"
    />
  </section>
</template>


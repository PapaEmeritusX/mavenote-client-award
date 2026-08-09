# Keyboard and input notes

These techniques came out of on-device testing in the merchant app. They look
odd on purpose. Changing them reintroduces bugs that are hard to reproduce on a
simulator.

## The viewport meta must not include `interactive-widget=resizes-content`

Tested on device: it re-flows the whole layout on every focus change, so the
form jumps each time the user moves between fields. The webview shrinks
`window.innerHeight` with the keyboard regardless of the flag, so it buys
nothing. See `nuxt.config.ts`.

## Digit fields use `inputmode="none"` plus `GlassNumericKeypad`

A native numeric keyboard changes height between field types, and on iOS that
height change detaches the caret and bounces the page. Suppressing the native
keyboard entirely and drawing our own keypad removes the whole class of bug.

Rules that come with it:

- **Scroll first, focus last.** Scroll the field into the safe area before
  focusing it, never after.
- **Open on `pointerup`, not `click`.** `click` fires late enough that iOS has
  already begun opening its own keyboard.
- **Use `.is-pressed`, not `:active`.** `:active` sticks on iOS after a scroll
  gesture starts on a key.
- **`focusTarget: false` for fields that coexist with native-keyboard fields.**
  Blurring a text field and focusing an `inputmode="none"` input keeps the
  native keyboard alive on iOS, leaving it lingering behind the keypad.
  Dismissal is then driven by an outside-tap listener instead of blur.

## Nothing may render in the iOS keyboard zone

Telegram paints the strip around the keyboard with the bottom-bar color, and
anything the page draws there is clipped or shows through. Use `v-show` on a
save bar rather than fading it with opacity, and keep
`setBottomBarColor` matched to the page background — in this app that is
`#000000` everywhere, set once in `plugins/telegram.client.ts`.

## Do not switch a phone input between `type="tel"` and `type="text"`

The keyboard height changes with the input type, and that change is what causes
the bounce and caret detach. Pick one type and keep it.

## The app is container-scrolled, and the container must be `.main-content`

`GlassNumericKeypad` and `useKeyboardAwareFocus` both find their scroll
container with `closest('.main-content')`. If that class is missing they do not
error — they just skip scrolling the focused field into view, and the keypad
covers what you are typing. `app/layouts/default.vue` therefore carries
`class="main-content h-dvh overflow-y-auto"`. Do not switch the app back to
document scrolling without also changing both lookups.

## Keypad-driven fields must carry `.kp-field`

The keypad's target is a non-focusable display `<div>`, not an `<input>`, so the
outside-tap listener cannot rely on `closest('input, textarea, select')` to know
that a tap landed on the field. Every wrapper around a keypad-driven field needs
`class="kp-field"`. Without it, tapping the field dismisses the keypad on
pointerdown and the consumer reopens it on pointerup — a visible flicker.

## Leftover merchant-app DOM hooks that do not exist here

This is a verbatim port, and not every class name the ported code queries for
was carried over into this app's layout. Two leftovers, left in place
deliberately rather than "cleaned up" without on-device verification:

- **`GlassNumericKeypad.vue`** looks for a scroll container via
  `closest('.main-content, .wizard-scroll')`. `.main-content` is real (see
  above); `.wizard-scroll` is not — there is no onboarding-wizard layout in
  this app yet. Harmless today: `scrollerOf()` still finds `.main-content`.
- **`GlassNumericKeypad.vue`**'s `revealAndPad()` and
  **`useKeyboardAwareFocus.ts`**'s `adjust()` both query
  `document.querySelector('.merchant-header')`, a fixed page header from the
  merchant app that this app has no equivalent of. Neither throws when it
  returns `null` — each falls back silently: `revealAndPad()` computes
  `safeTop` as `0 + 12` (a bare 12px reveal margin with no header height to
  clear), and `useKeyboardAwareFocus.ts` falls back to the current
  `visualViewport` top plus its `margin` param.

Do not delete these lookups to "fix" the leftover — nobody has verified on
device that the fallback margins are enough once a real page header exists
here. If this app grows a fixed header, give it `class="merchant-header"` (or
update both lookups together) rather than leaving the fallback silently doing
less than intended.

## Edge-swipe-back and the scroll container

`EdgeSwipeIndicator` freezes scrolling for the duration of a swipe so the page
does not slide underneath the gesture. It locks `.main-content`, **not**
`document.body` — the merchant app locks body, but this app is container-scrolled
(see above), so locking body would do nothing at all.

It also unlocks on unmount. A gesture still in flight when the layout tears down
would otherwise leave the scroller frozen permanently.

## Swipe-to-minimise is off by default, and armed only by the handle

Telegram's vertical swipe closes the Mini App, and it fires on any downward drag
— including one that starts as a scroll. `plugins/telegram.client.ts` therefore
calls `disableVerticalSwipes()` app-wide.

`TelegramDragHandle.vue` hands the gesture back deliberately: it calls
`enableVerticalSwipes()` on `touchstart` and disables it again on `touchend`, so
minimising is only possible while the handle at the top of the screen is held.

It also re-disables on a timer, on unmount, and when the page is hidden. The
merchant app restores the gesture on `touchend` alone, which leaves it armed if
that event is never delivered — the WebView can swallow it when a gesture is
taken over — and the next incidental scroll then dismisses the app.

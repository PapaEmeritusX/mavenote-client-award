export {}

interface TelegramSafeAreaInset {
  top: number
  bottom: number
  left: number
  right: number
}

/** Payload shape of the requestContact callback on Bot API 6.9+. */
interface TelegramContactResponse {
  status: 'sent' | 'cancelled'
  /** Raw signed payload: "contact=…&auth_date=…&hash=…" */
  response?: string
  responseUnsafe?: unknown
}

interface TelegramPopupButton {
  /** Returned to the callback when pressed. Omitted for `cancel`/`close`. */
  id?: string
  type?: 'default' | 'ok' | 'close' | 'cancel' | 'destructive'
  /** Ignored for `ok`/`close`/`cancel`, which Telegram labels and localizes. */
  text?: string
}

interface TelegramPopupParams {
  title?: string
  /** 1–256 characters. */
  message: string
  buttons?: TelegramPopupButton[]
}

interface TelegramWebApp {
  initData: string
  initDataUnsafe: {
    user?: { id: number; first_name?: string; last_name?: string; language_code?: string }
    start_param?: string
  }
  version: string
  platform: string
  colorScheme: 'light' | 'dark'
  isFullscreen?: boolean
  safeAreaInset?: TelegramSafeAreaInset
  contentSafeAreaInset?: TelegramSafeAreaInset

  ready(): void
  expand(): void
  close(): void
  isVersionAtLeast(version: string): boolean
  disableVerticalSwipes?(): void
  /**
   * Re-enables Telegram's swipe-down-to-minimise gesture. Kept off app-wide and
   * turned on only while the drag handle is held — see TelegramDragHandle.vue.
   */
  enableVerticalSwipes?(): void
  isVerticalSwipesEnabled?: boolean
  requestFullscreen?(): void
  lockOrientation?(): void
  setBackgroundColor?(color: string): void
  setHeaderColor?(color: string): void
  setBottomBarColor?(color: string): void
  requestContact?(
    callback: (shared: boolean, response?: TelegramContactResponse | string) => void,
  ): void
  /**
   * Bot API 6.0+. The only safe way out of the Mini App to the wider web.
   * `location.href = url` navigates the WebView itself and destroys the SPA;
   * `window.open` is the fallback, not the first choice.
   *
   * "External browser" is Telegram's own wording and is literally true on iOS,
   * which always hands off to the system; Android opens its in-app browser
   * instead. Either way the Mini App stays alive behind it.
   *
   * Options are deliberately untyped-away here: `try_instant_view` and
   * `try_browser` both interfere with a site's own app handoff, and nothing in
   * this app wants that. Call it with the url alone.
   *
   * Only handles http/https. A `tel:` url raises `WebAppTgUrlInvalid`, which is
   * why phone numbers go through `window.open` instead.
   */
  openLink?(url: string): void
  /**
   * Bot API 6.1+. For `https://t.me/…` only — `openLink` would open the web
   * preview of the profile rather than the chat.
   *
   * On clients below 7.0 this closes the Mini App on its way out. That is
   * documented Telegram behaviour and there is no flag to prevent it.
   */
  openTelegramLink?(url: string): void
  /**
   * Bot API 6.4+. The only clipboard read that works inside the Telegram iOS
   * WebView — `navigator.clipboard.readText()` is unavailable there. Passes
   * `null` when access is denied, and may never call back at all, so callers
   * must time out rather than await it indefinitely.
   */
  readTextFromClipboard?(callback: (text: string | null) => void): void

  /**
   * Bot API 6.4+. Unlike `readTextFromClipboard`, this carries NO
   * attachment-menu restriction and no documented user-gesture requirement.
   *
   * The callback fires **every time** the scanner reads a code, not once per
   * session — returning `true` is what closes the popup. A handler that does not
   * guard will run its action repeatedly off one physical QR code.
   *
   * Camera-permission denial is undocumented: there is no error channel, and
   * `scanQrPopupClosed` (7.7+) carries no parameters, so a denial and a
   * user-dismissal are indistinguishable.
   */
  showScanQrPopup?(
    params: { text?: string },
    callback?: (text: string) => boolean | void,
  ): void
  closeScanQrPopup?(): void

  /**
   * Bot API 6.2+. `showPopup` reports the pressed button's **id**, or `null`
   * when the popup was dismissed without pressing one — unlike `showConfirm`,
   * which reports a boolean. Optional members on purpose: the `?.()` they force
   * at every call site is the version gate.
   */
  showPopup?(params: TelegramPopupParams, callback?: (buttonId: string | null) => void): void
  showConfirm?(message: string, callback?: (confirmed: boolean) => void): void
  showAlert?(message: string, callback?: () => void): void

  /**
   * Bot API 6.2+. The only guard that reaches Telegram's own chrome — the ✕, the
   * header swipe, Android's system back. Takes no arguments: its copy is fixed
   * and localized by Telegram, and cannot be changed.
   */
  enableClosingConfirmation?(): void
  disableClosingConfirmation?(): void
  isClosingConfirmationEnabled?: boolean

  /**
   * Generic event bus. Typed loosely on purpose: the payload differs per event
   * and several carry none at all, so a union here would be more ceremony than
   * safety for the one event this app listens to.
   *
   * `scanQrPopupClosed` (7.7+) is the only signal that the scanner went away
   * without a successful read — the user tapped the platform's close, swiped
   * back, or denied camera access. All three are indistinguishable from here.
   */
  onEvent?(event: string, handler: (...args: unknown[]) => void): void
  offEvent?(event: string, handler: (...args: unknown[]) => void): void

  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void }
  /**
   * The entry Telegram puts in its own ⋮ menu, beside the close button.
   * Bot API 7.0 — gate on `isVersionAtLeast('7.0')`; on older clients the
   * object is absent and `show()` would throw.
   */
  SettingsButton?: {
    show(): void
    hide(): void
    onClick(cb: () => void): void
    offClick(cb: () => void): void
  }
  MainButton: {
    text: string
    isVisible: boolean
    show(): void
    hide(): void
    enable(): void
    disable(): void
    showProgress(leaveActive?: boolean): void
    hideProgress(): void
    setText(text: string): void
    setParams(params: Record<string, unknown>): void
    onClick(cb: () => void): void
    offClick(cb: () => void): void
  }
  HapticFeedback: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void
    notificationOccurred(type: 'error' | 'success' | 'warning'): void
    selectionChanged(): void
  }
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp }
    TelegramWebviewProxy?: unknown
  }
}

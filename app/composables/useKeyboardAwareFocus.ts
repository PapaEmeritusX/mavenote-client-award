// Keeps the focused input above the on-screen keyboard and below the fixed
// page header while the keyboard is animating open. On mobile (and especially
// in the Telegram WebView) multiple things shift layout during and after the
// keyboard transition:
//  - the browser's own focus-induced scroll (fast)
//  - visualViewport.resize fires several times as the keyboard slides in
//  - Telegram's `viewport_changed` re-computes safe-area CSS vars, which can
//    change padding on the scroll container
//  - opacity / visibility transitions bound to isTyping can complete ~300 ms
//    later
//
// A single timed correction can't cover all of those — so we re-check the
// focused input's position across the full opening window at a few fixed
// checkpoints and also react to every visualViewport resize. Each adjustment
// is an instant snap (no smooth animation), so the user never sees an
// animated correction fighting the browser's own scroll.
//
// This is a ONE-TIME reveal: it lifts the field above the keyboard right after
// focus, then gets out of the way. The moment the user puts a finger down to
// scroll, we tear the whole session down (finish()) and never correct again for
// this focus — so manual scrolling is never yanked back to the field. The old
// design instead suspended during the touch and re-ran a correction on touchend;
// that touchend snap is what made the page "fight back" and scroll itself back
// up to the focused input, so it is gone.
export const scrollFocusedInputIntoSafeArea = (
  el?: HTMLElement | null,
  options: { margin?: number; maxMs?: number; container?: HTMLElement | null; single?: boolean } = {}
): void => {
  if (typeof window === 'undefined') return;
  const { margin = 16, maxMs = 1400, container, single = false } = options;

  const vv = window.visualViewport;
  const targetEl = el ?? (document.activeElement as HTMLElement | null);
  if (!targetEl) return;

  // An explicit container wins (e.g. the wizard's own scroller, which is NOT
  // `.main-content`). Otherwise fall back to the historical `.main-content`
  // lookup so existing callers are unaffected.
  const scrollContainer =
    container ?? (targetEl.closest('.main-content') as HTMLElement | null) ?? null;

  let done = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  // onResize is attached only on the fresh-keyboard-open path; null on a switch.
  let onResize: (() => void) | null = null;
  let onUserTouch: (() => void) | null = null;

  const finish = () => {
    if (done) return;
    done = true;
    for (const t of timers) clearTimeout(t);
    if (vv && onResize) {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onResize);
    }
    if (onUserTouch) window.removeEventListener('touchstart', onUserTouch);
  };

  const adjust = () => {
    if (done) return;
    if (document.activeElement !== targetEl) {
      finish();
      return;
    }

    // Skip while iOS is mid visual-viewport pan (offsetTop transiently non-zero
    // as it reveals the field, then reverts to 0 a few frames later). Correcting
    // against that transient viewport would scroll the container by the wrong
    // amount. We only act once the layout viewport has settled (offsetTop ≈ 0),
    // and the resize/scroll listeners below re-fire adjust() when it does.
    if (vv && Math.abs(vv.offsetTop) > 1) return;

    const viewportTop = vv?.offsetTop ?? 0;
    const viewportHeight = vv?.height ?? window.innerHeight;
    const viewportBottom = viewportTop + viewportHeight;

    const header = document.querySelector('.merchant-header') as HTMLElement | null;
    const headerBottom = header
      ? header.getBoundingClientRect().bottom
      : viewportTop;

    const safeTop = Math.max(headerBottom, viewportTop) + margin;
    const safeBottom = viewportBottom - margin;

    const rect = targetEl.getBoundingClientRect();
    let delta = 0;
    if (rect.bottom > safeBottom) {
      delta = rect.bottom - safeBottom;
    } else if (rect.top < safeTop) {
      delta = rect.top - safeTop;
    }

    if (Math.abs(delta) <= 4) return;

    if (scrollContainer) {
      scrollContainer.scrollBy({ top: delta, behavior: 'auto' });
    } else {
      targetEl.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    }
  };

  // Is the keyboard ALREADY open at focus time? Then this is a field-to-field
  // SWITCH, not a fresh keyboard open — there is no opening animation to track.
  // visualViewport 'resize' never fires (height isn't changing), and the early
  // [0,150] checkpoints would only re-snap against iOS's own in-flight native
  // focus-scroll for the newly focused field = the visible "jerk on switch".
  // Same >100px shrink heuristic useKeyboardState uses to call the keyboard open.
  const keyboardAlreadyOpen = vv ? (window.innerHeight - vv.height) > 100 : false;

  // The reveal is a one-shot: as soon as the user puts a finger down, they are
  // taking control (scrolling, or an iOS long-press-space trackpad cursor drag),
  // so we stop correcting entirely for this focus. The focusing tap's own
  // touchstart has already fired by the time this listener is attached (focus
  // lands on touchend), so this only catches a *subsequent* gesture — never the
  // tap that opened/switched the field.
  onUserTouch = () => finish();
  window.addEventListener('touchstart', onUserTouch, { passive: true });

  if (single) {
    // SINGLE mode (wizard): EVENT-DRIVEN, not time-guessed. On-device recording
    // proved the keyboard opens LATE here — visualViewport doesn't shrink until
    // ~460ms after focus (8/8 fresh opens: 443–473ms). A fixed 320ms snap fired
    // BEFORE the keyboard existed, measured the full-height viewport, saw the
    // field as already-safe (delta=0) and never scrolled — so lower fields sat
    // under the keyboard. Instead, drive adjust() off the visualViewport `resize`
    // event itself (that event IS the keyboard landing) plus its `scroll` (iOS's
    // offsetTop pan + revert). The delta ≤ 4 guard makes every call idempotent,
    // so no overshoot once the field is in the band. Late fallback checkpoints
    // cover the field-switch case (keyboard already open ⇒ no resize fires) and
    // any device whose keyboard lands after the others.
    onResize = () => adjust();
    if (vv) {
      vv.addEventListener('resize', onResize);
      vv.addEventListener('scroll', onResize);
    }
    for (const ms of [350, 500, 700]) {
      timers.push(setTimeout(adjust, ms));
    }
  } else if (keyboardAlreadyOpen) {
    // SWITCH: no resize listener, no early cascade. Two LATE checkpoints, both
    // after iOS's already-open focus-scroll has settled; once settled they read
    // the same rect and the delta ≤ 4 guard makes them no-ops — so switching
    // between two already-visible fields does ZERO scrolling (the common case).
    // At most one calm snap, only if the new field was under the keyboard/header.
    timers.push(setTimeout(adjust, 250));
    timers.push(setTimeout(adjust, 450));
  } else {
    // FRESH OPEN: track the multi-frame keyboard-open animation. visualViewport
    // emits `resize` repeatedly as the keyboard slides in; snap on each. The
    // checkpoints catch late shifts that don't trigger resize — Telegram
    // re-writing safe-area CSS vars, or a ~300 ms opacity/layout transition
    // completing. Once the field is in the safe band each checkpoint is a no-op.
    onResize = () => adjust();
    if (vv) vv.addEventListener('resize', onResize);
    const checkpoints = [0, 150, 350, 600];
    for (const ms of checkpoints) {
      timers.push(setTimeout(adjust, ms));
    }
  }

  // Hard ceiling.
  timers.push(setTimeout(finish, maxMs));
};

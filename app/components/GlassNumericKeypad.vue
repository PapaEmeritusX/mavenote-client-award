<template>
  <Teleport to="body">
    <Transition name="keypad-slide">
      <!-- pointerdown.prevent everywhere: focus is a preventable default action
           of pointerdown, so keypad taps never steal focus from the target
           input. Tap-outside dismissal can't fire either — the panel is
           teleported to body, OUTSIDE the page's @click="dismissKeyboard"
           wrapper, and dismissKeyboard also excludes .glass-keypad explicitly. -->
      <div
        v-if="visible"
        ref="panelRef"
        class="glass-keypad fixed bottom-0 left-0 right-0 z-[60] rounded-t-3xl border-t border-border bg-surface backdrop-blur-xl"
        style="padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0.75rem)); box-shadow: 0 -8px 32px rgba(0, 0, 0, 0.12); touch-action: none;"
        @pointerdown.prevent
      >
        <!-- Press feedback is JS-driven (.is-pressed): pointerdown.prevent
             suppresses the compatibility mousedown that would set :active, and
             iOS gates touch :active anyway — :active alone never shows here. -->
        <div class="px-4 pt-3 pb-1 grid grid-cols-3 gap-2 max-w-md mx-auto">
          <button
            v-for="d in digits"
            :key="d"
            type="button"
            class="keypad-key"
            :class="{ 'is-pressed': pressedKey === d }"
            @pointerdown.prevent="press(d)"
            @pointerup="release"
            @pointercancel="release"
          >{{ d }}</button>
          <button
            type="button"
            class="keypad-key keypad-key-muted"
            :class="{ 'is-pressed': pressedKey === 'backspace' }"
            :aria-label="$t('common.delete')"
            @pointerdown.prevent="startBackspace"
            @pointerup="stopBackspace"
            @pointercancel="stopBackspace"
            @pointerleave="stopBackspace"
          >
            <Delete class="w-6 h-6 mx-auto" />
          </button>
          <button
            type="button"
            class="keypad-key"
            :class="{ 'is-pressed': pressedKey === '0' }"
            @pointerdown.prevent="press('0')"
            @pointerup="release"
            @pointercancel="release"
          >0</button>
          <button
            type="button"
            class="keypad-key keypad-key-done"
            :class="{ 'is-pressed': pressedKey === 'done' }"
            :aria-label="$t('common.done')"
            @pointerdown.prevent="pressDone"
            @pointerup="release"
            @pointercancel="release"
          >
            <Check class="w-6 h-6 mx-auto" />
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script lang="ts">
// Module-level singleton: the tallest visualViewport height ever seen = the
// "no native keyboard" full height. We CANNOT detect "keyboard closed" by
// comparing visualViewport.height to window.innerHeight, because this iOS
// Telegram WebView shrinks innerHeight TOGETHER with the keyboard (both are the
// small value while the keyboard is open), so that check always reads "closed"
// and the keypad would open on top of a still-closing keyboard = the jump.
// Tracking the running max is reliable: when the keyboard closes, vv.height
// returns to this max. One listener for the whole app (module scope).
let maxVvHeight = 0;
if (typeof window !== 'undefined' && window.visualViewport) {
  const _vv = window.visualViewport;
  maxVvHeight = _vv.height;
  _vv.addEventListener('resize', () => { if (_vv.height > maxVvHeight) maxVvHeight = _vv.height; });
}
</script>

<script setup lang="ts">
// In-page numeric keypad for digit-only fields. The native iOS keyboard is
// never summoned for these fields (they use inputmode="none"), so the
// keyboard-height-change bounce / caret detach documented on the wizard phone
// field is impossible by construction.
//
// Open protocol (watch on `target`): if another field with a native keyboard is
// focused, blur it and WAIT for the keyboard to fully close before focusing the
// target — focusing while the keyboard is still animating is exactly the
// viewport race this component exists to avoid.
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { Delete, Check } from 'lucide-vue-next';

const props = withDefaults(defineProps<{
  /** The input to type into. Non-null opens the keypad, null closes it. */
  target: HTMLElement | null;
  /**
   * Whether to focus the target input. Default true (services-create / variant
   * cards: the input is focused so it shows a native caret). Set FALSE for fields
   * that coexist with native-keyboard fields (the wizard phone fields): on iOS,
   * blurring a text field and then focusing another input — even inputmode="none"
   * — keeps the native keyboard alive, which leaves it lingering behind the keypad
   * (verified by on-device recording: vvH stayed 539 with vvTop=-335, exposing the
   * html background and shoving the page). With focusTarget=false the target is
   * never focused, so iOS closes the keyboard and the keypad is the only thing on
   * screen. Dismissal is then driven by an outside-tap listener (no blur to rely on).
   */
  focusTarget?: boolean;
}>(), { focusTarget: true });

const emit = defineEmits<{
  (e: 'key', digit: string): void;
  (e: 'backspace'): void;
  (e: 'done'): void;
  /** Emitted (focusTarget=false only) when the user taps outside the keypad and fields. */
  (e: 'dismiss'): void;
}>();

const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const visible = ref(false);
const panelRef = ref<HTMLElement | null>(null);

const haptic = () => {
  try {
    (window as any).Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
  } catch { /* not in Telegram */ }
};

// Visual pressed state, driven from pointer events (see template comment).
// Implicit touch pointer capture guarantees pointerup reaches the button even
// if the finger lifts elsewhere, so release always fires.
const pressedKey = ref<string | null>(null);
const release = () => { pressedKey.value = null; };

const press = (d: string) => {
  pressedKey.value = d;
  haptic();
  emit('key', d);
};

const pressDone = () => {
  pressedKey.value = 'done';
  haptic();
  emit('done');
};

// Hold-to-repeat for backspace
let bsDelay: ReturnType<typeof setTimeout> | null = null;
let bsRepeat: ReturnType<typeof setInterval> | null = null;
const startBackspace = () => {
  stopBackspace(); // a second contact while one is down must not leak the first timer
  pressedKey.value = 'backspace';
  haptic();
  emit('backspace');
  bsDelay = setTimeout(() => {
    bsRepeat = setInterval(() => emit('backspace'), 70);
  }, 450);
};
const stopBackspace = () => {
  if (bsDelay) { clearTimeout(bsDelay); bsDelay = null; }
  if (bsRepeat) { clearInterval(bsRepeat); bsRepeat = null; }
  if (pressedKey.value === 'backspace') pressedKey.value = null;
};

const raf = () => new Promise<void>(r => requestAnimationFrame(() => r()));

// Resolve once the native keyboard (if any) has fully closed: visualViewport
// height stops changing AND is back near the no-keyboard full height (maxVvHeight,
// NOT innerHeight — innerHeight is unreliable here, see the module block above).
// maxMs is generous because this WebView's keyboard closes LATE (~460ms); if we
// returned early the keypad would open over a still-closing keyboard = the jump.
const waitKeyboardGone = async (maxMs = 1000) => {
  const vv = window.visualViewport;
  if (!vv) { await new Promise(r => setTimeout(r, 350)); return; }
  const closedEnough = () => vv.height >= maxVvHeight - 60;
  const start = performance.now();
  let last = vv.height;
  let stable = 0;
  while (performance.now() - start < maxMs) {
    await raf();
    if (Math.abs(vv.height - last) < 1) {
      stable++;
      if (stable >= 6 && closedEnough()) return;
    } else {
      stable = 0;
      last = vv.height;
    }
  }
};

// The visible "card" around the input, so the whole field (label included) is
// revealed above the keypad, not just the input line. In the source this
// matched three merchant-app class names (.recessed-field, .variant-field-
// wrapper, .field-container); here every keypad-driven field wrapper carries
// the single `.kp-field` convention instead — see docs/keyboard.md.
const fieldCard = (el: HTMLElement): HTMLElement =>
  (el.closest('.kp-field') as HTMLElement) ?? el;

// The scroll container the field lives in: .main-content on the settings/create
// pages, .wizard-scroll in the onboarding wizard layout.
const scrollerOf = (el: HTMLElement): HTMLElement | null =>
  el.closest('.main-content, .wizard-scroll') as HTMLElement | null;

// Bottom padding on the scroller while the keypad is up, so fields near the
// page bottom can still scroll above it. Padding-bottom never shifts content
// currently on screen (unlike header-height changes — see the wizard lessons).
let paddedScroller: HTMLElement | null = null;
let prevPadding = '';
const unpad = () => {
  if (paddedScroller) {
    paddedScroller.style.paddingBottom = prevPadding;
    paddedScroller = null;
    prevPadding = '';
  }
};

const revealAndPad = (el: HTMLElement) => {
  const panel = panelRef.value;
  if (!panel) return;
  // The slide-in animates transform only, so offsetHeight is final immediately.
  const keypadH = panel.offsetHeight;
  const scroller = scrollerOf(el);
  if (scroller && paddedScroller !== scroller) {
    unpad();
    paddedScroller = scroller;
    prevPadding = scroller.style.paddingBottom;
    scroller.style.paddingBottom = `${keypadH + 16}px`;
  }
  const header = document.querySelector('.merchant-header');
  const safeTop = (header ? header.getBoundingClientRect().bottom : 0) + 12;
  const safeBottom = window.innerHeight - keypadH - 12;
  const rect = fieldCard(el).getBoundingClientRect();
  let delta = 0;
  if (rect.bottom > safeBottom) delta = rect.bottom - safeBottom;
  else if (rect.top < safeTop) delta = rect.top - safeTop;
  // Instant snap, never smooth: this scroll must be FINISHED before the field
  // is focused. iOS paints the caret where the field sits at focus time and
  // does not repaint it while the scroll container moves underneath — any
  // movement after focus leaves the caret stranded at the old position.
  if (Math.abs(delta) > 4 && scroller) scroller.scrollBy({ top: delta, behavior: 'auto' });
};

// Outside-tap dismissal for the no-focus mode (focusTarget=false). Without a
// focused input there is no blur to close the keypad, so we watch for a tap that
// is neither on the keypad nor on any field/field-card, and ask the parent to
// close. Taps on other fields are ignored here — those fields open/close the
// keypad themselves (so phone→phone and phone→text switches don't flicker).
const onOutsidePointer = (e: PointerEvent) => {
  const t = e.target as HTMLElement | null;
  if (!t) return;
  if (panelRef.value?.contains(t)) return;
  if (t.closest?.('input, textarea, select, .kp-field')) return;
  emit('dismiss');
};
const bindOutside = () => document.addEventListener('pointerdown', onOutsidePointer, true);
const unbindOutside = () => document.removeEventListener('pointerdown', onOutsidePointer, true);

// ORDER MATTERS: panel → pad → scroll → (only in focus mode) focus. The caret is
// painted at the field's position AT FOCUS TIME and iOS does not move it when the
// scroll container scrolls afterwards — focusing before the reveal scroll strands
// the caret below the field. All geometry must be final before focus().
watch(() => props.target, async (el, prev) => {
  if (el) {
    const active = document.activeElement as HTMLElement | null;
    // Blur any focused native-keyboard field so iOS closes the keyboard. In
    // no-focus mode this is the ONLY focus action — we never focus `el`, so the
    // keyboard stays closed and the keypad is the only thing on screen.
    if (active && active !== el && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      active.blur();
      await waitKeyboardGone();
      if (props.target !== el) return; // target switched while waiting
    }
    visible.value = true;
    if (props.focusTarget === false) bindOutside();
    await nextTick(); // panel mounted; transform-only transition → height is final
    await raf();
    if (props.target !== el) return;
    revealAndPad(el); // instant snap — geometry settled within this frame
    if (props.focusTarget !== false) {
      await raf();
      if (props.target !== el) return;
      el.focus({ preventScroll: true });
      // Re-assert the caret at the end of the value so WebKit recomputes its
      // position against the now-final layout.
      try {
        const input = el as HTMLInputElement;
        const len = input.value?.length ?? 0;
        input.setSelectionRange?.(len, len);
      } catch { /* selection not supported — fine */ }
    }
  } else {
    visible.value = false;
    unbindOutside();
    stopBackspace();
    unpad();
  }
});

onUnmounted(() => {
  unbindOutside();
  stopBackspace();
  unpad();
  // Backstop, not a replacement, for the onBeforeRouteLeave guard that closes
  // the keypad before navigating: if the 220ms leave transition hasn't
  // finished by the time the parent unmounts (a backgrounded tab, an
  // interrupted transition, a slow device), Vue hands this Teleported node's
  // removal to the transition's own callback — but if that callback never
  // fires, nothing else ever removes it, and `.glass-keypad` is orphaned in
  // <body> on the destination page forever. Removing it here if it's still
  // attached makes that impossible rather than merely unlikely.
  if (panelRef.value?.isConnected) panelRef.value.remove();
});
</script>

<style scoped>
/* One backdrop-blur on the container (above), flat keys, transform-only
   feedback — keeps the keypad cheap on iOS GPUs. No per-key shadows/blur. */
.keypad-key {
  height: 3.25rem;
  border-radius: 1rem;
  font-size: 1.5rem;
  font-weight: 600;
  color: var(--color-fg);
  background: var(--color-surface-raised);
  transition: transform 75ms ease;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
}

.keypad-key:active,
.keypad-key.is-pressed {
  transform: scale(0.95);
  background: var(--color-border);
}

.keypad-key-muted {
  color: var(--color-fg-muted);
}

.keypad-key-done {
  color: var(--color-action-fg);
  background: var(--color-action);
}

.keypad-key-done:active,
.keypad-key-done.is-pressed {
  background: var(--color-fg-muted);
}

.keypad-slide-enter-active,
.keypad-slide-leave-active {
  transition: transform 220ms cubic-bezier(0.32, 0.72, 0, 1);
  will-change: transform;
}

.keypad-slide-enter-from,
.keypad-slide-leave-to {
  transform: translateY(100%);
}
</style>

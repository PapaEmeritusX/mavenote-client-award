import { ref, onMounted, onUnmounted } from 'vue';
import { createLogger } from '~/lib/logger';

// Sanctioned deviation from the verbatim port: the source used unconditional
// console.log for every focus/blur, the only ungated console output in
// app/. Routed through the scoped logger (.debug is suppressed unless
// NUXT_PUBLIC_DEBUG_LOGS is set) instead of deleting the narration outright.
const log = createLogger('Keyboard');

// Global keyboard state shared across all components
const isKeyboardOpen = ref(false);
const isTyping = ref(false);
// Approximate on-screen keyboard height (px), derived from visualViewport shrink
const keyboardHeight = ref(0);

let typingTimeout: ReturnType<typeof setTimeout> | null = null;

export const useKeyboardState = () => {
  const initialViewportHeight = ref(0);

  // Detect keyboard open/close via viewport resize
  // Only consider viewport changes when an input is focused to avoid false positives
  // from page content changes (like modal collapse)
  const handleViewportChange = () => {
    if (typeof window !== 'undefined' && window.visualViewport) {
      // Only use viewport height changes when an input is actually focused
      const activeElement = document.activeElement;
      const isInputFocused = activeElement?.tagName === 'INPUT' || activeElement?.tagName === 'TEXTAREA';

      if (!isInputFocused) {
        // If no input is focused, don't let viewport changes affect keyboard state
        return;
      }

      const currentHeight = window.visualViewport.height;
      const heightDifference = initialViewportHeight.value - currentHeight;

      // If viewport height decreased by more than 100px, keyboard is likely open
      isKeyboardOpen.value = heightDifference > 100;
      keyboardHeight.value = isKeyboardOpen.value ? Math.max(0, heightDifference) : 0;
    }
  };

  // Detect focus on input elements - immediately hide bottom nav
  const handleFocusIn = (event: FocusEvent) => {
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      // Immediately set keyboard open state
      isTyping.value = true;
      isKeyboardOpen.value = true;

      log.debug('detected: OPEN');
      // (Zoom is already locked by the base viewport meta — no per-focus rewrite,
      //  which would otherwise trigger a viewport reflow/jerk on every focus.)
    }
  };

  const handleFocusOut = (event: FocusEvent) => {
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      // Clear any existing timeout
      if (typingTimeout) {
        clearTimeout(typingTimeout);
      }

      // Delay before marking as not typing to avoid flicker when switching between inputs
      typingTimeout = setTimeout(() => {
        const activeElement = document.activeElement;
        if (activeElement?.tagName !== 'INPUT' && activeElement?.tagName !== 'TEXTAREA') {
          isTyping.value = false;
          isKeyboardOpen.value = false;
          keyboardHeight.value = 0;

          log.debug('detected: CLOSED');
          // (No viewport-meta restore needed — we never mutate it on focus.)
        }
      }, 200);
    }
  };

  // Setup keyboard detection
  const setupKeyboardDetection = () => {
    if (typeof window !== 'undefined') {
      // Clear any pending timeout from previous page to prevent stale state
      if (typingTimeout) {
        clearTimeout(typingTimeout);
        typingTimeout = null;
      }

      // ALWAYS reset state first on setup to prevent stale state from previous page
      isKeyboardOpen.value = false;
      isTyping.value = false;
      keyboardHeight.value = 0;

      // Store initial viewport height
      initialViewportHeight.value = window.visualViewport?.height || window.innerHeight;

      // Check if any input is already focused on setup (rare edge case)
      const activeElement = document.activeElement;
      if (activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA')) {
        isKeyboardOpen.value = true;
        isTyping.value = true;
        log.debug('detected on setup: OPEN (input already focused)');
      }

      // Listen for viewport changes (keyboard open/close)
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', handleViewportChange);
      }

      // Listen for focus events on inputs
      document.addEventListener('focusin', handleFocusIn);
      document.addEventListener('focusout', handleFocusOut);
    }
  };

  // Cleanup
  const cleanupKeyboardDetection = () => {
    if (typeof window !== 'undefined') {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleViewportChange);
      }
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    }

    // Clear timeout
    if (typingTimeout) {
      clearTimeout(typingTimeout);
      typingTimeout = null;
    }

    // Reset global keyboard state to prevent stale state across navigation
    isKeyboardOpen.value = false;
    isTyping.value = false;
    keyboardHeight.value = 0;

    log.debug('state reset during cleanup');
  };

  return {
    isKeyboardOpen,
    isTyping,
    keyboardHeight,
    setupKeyboardDetection,
    cleanupKeyboardDetection
  };
};

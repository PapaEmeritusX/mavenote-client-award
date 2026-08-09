<script setup lang="ts">
import {
  BOOT_STAMP_KEY,
  MARK_PATH,
  MAX_DPR,
  SPLASH_LOOP_MS,
  SPLASH_REST_AT,
  adoptBootPhase,
  drawSplashFrame,
  splashFrameAt,
  type SplashSurface,
} from '~/lib/splash'

const { t } = useI18n()

const canvas = ref<HTMLCanvasElement | null>(null)

/**
 * The boot splash in `app/spa-loading-template.html` has been running this
 * same animation since before the bundle loaded, and Nuxt deletes it the
 * instant this component's tree mounts. Starting our own copy from zero would
 * snap a mark that fills the screen back to a dot in a single frame, so we
 * pick up wherever the boot copy had got to. See lib/splash.ts for why this is
 * read here in `setup` rather than in `onMounted`.
 *
 * Guarded for the server only out of caution — with `ssr: false` no page
 * component ever renders there — because the alternative is a build that dies
 * on `document is not defined` if that ever changes.
 */
const adopted = import.meta.client
  ? adoptBootPhase(
      document,
      performance.now(),
      (window as unknown as Record<string, unknown>)[BOOT_STAMP_KEY],
    )
  : null

/** Kept off a hardcoded literal so it cannot quietly go stale. */
const year = new Date().getFullYear()

let raf = 0
let stopResize: (() => void) | null = null

onMounted(() => {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return

  const path = new Path2D(MARK_PATH)
  // Read from the palette rather than written here, so the mark cannot drift
  // from --color-fg. See main.css.
  const stroke =
    getComputedStyle(document.documentElement).getPropertyValue('--color-fg').trim() || '#fafafa'

  let surface: SplashSurface = { width: 0, height: 0, dpr: 1, stroke }

  /**
   * The canvas is only ever the size of the screen, however large the mark
   * becomes — that is the whole point of drawing rather than scaling. The
   * backing store follows the device ratio so edges land on real pixels.
   */
  function measure() {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    const width = el!.clientWidth || window.innerWidth
    const height = el!.clientHeight || window.innerHeight
    el!.width = Math.round(width * dpr)
    el!.height = Math.round(height * dpr)
    surface = { width, height, dpr, stroke }
  }

  /** The resting stop, for when motion is unwelcome. */
  const still = () =>
    drawSplashFrame(ctx, path, surface, splashFrameAt((SPLASH_REST_AT / 100) * SPLASH_LOOP_MS))

  const start = performance.now() - (adopted ?? 0)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  function frame(now: number) {
    drawSplashFrame(ctx!, path, surface, splashFrameAt(now - start))
    raf = requestAnimationFrame(frame)
  }

  function onResize() {
    measure()
    if (reduced) still()
  }

  measure()
  if (reduced) {
    still()
  } else {
    // Primed synchronously — the first rAF can be a long way off while the app
    // is still hydrating, and until then the canvas would show nothing at all.
    drawSplashFrame(ctx, path, surface, splashFrameAt(performance.now() - start))
    raf = requestAnimationFrame(frame)
  }

  window.addEventListener('resize', onResize)
  stopResize = () => window.removeEventListener('resize', onResize)
})

onUnmounted(() => {
  cancelAnimationFrame(raf)
  stopResize?.()
})
</script>

<template>
  <!--
    `role="status"` with a label rather than visible text: the animation is the
    loading indicator, and anything rendered beside it would be zoomed straight
    past. The canvas carries no meaning a screen reader can use.
  -->
  <div class="mv-splash" role="status" :aria-label="t('auth.signingIn')">
    <canvas ref="canvas" class="mv-canvas" aria-hidden="true" />
    <p class="mv-footer">
      <span>{{ year }}</span>
      <span aria-hidden="true" class="mv-footer-dot">·</span>
      <span>mavenote.com</span>
    </p>
  </div>
</template>

<style scoped>
/*
  Fixed and clipping. The mark is drawn, not laid out, so nothing here can
  overflow — but the splash still has to cover the whole viewport rather than
  the padded box `.main-content` gives it.
*/
.mv-splash {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: var(--color-bg);
}

.mv-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

/* Pinned below the zooming mark, out of the animation entirely. */
.mv-footer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(var(--tg-bottom-offset, 0px) + 1.25rem);
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  font-size: 0.75rem;
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--color-fg-subtle);
  pointer-events: none;
  user-select: none;
}

.mv-footer-dot {
  opacity: 0.6;
}
</style>

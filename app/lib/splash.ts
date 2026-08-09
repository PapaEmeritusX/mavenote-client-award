/**
 * The Mavenote mark, and the splash animation that carries it.
 *
 * Two copies of this animation are on screen during a cold start:
 * `app/spa-loading-template.html`, which Nuxt inlines into the initial HTML
 * and which therefore cannot import anything, and `AppSplash.vue`, which can.
 * This module is the source of truth for both, and
 * `tests/lib/splash.test.ts` fails if either copy drifts from it.
 */

/**
 * The mark, traced from the source artwork and verified against it pixel by
 * pixel. Four subpaths, in order: the left blade, the right blade together
 * with the foot it descends into (the notch is the re-entrant corner at
 * 163,227 → 236,154), and the two stems.
 *
 * Every edge is a true vertical or a true 45° diagonal, so the coordinates are
 * exact rather than sampled — do not "clean up" the .5s at 101.5 132.5, which
 * is where two 45° lines genuinely cross.
 */
export const MARK_PATH =
  'M0 0H64L149 85L101.5 132.5L0 31Z ' +
  'M264 0H328V31L163 196V227L236 154V249L164 321L92 249V172Z ' +
  'M0 63L69 132V363L0 294Z ' +
  'M328 63L259 132V363L328 294Z'

/** The glyph's own box. Every coordinate above lies inside it. */
export const MARK_BOX_W = 328
export const MARK_BOX_H = 363

/**
 * In glyph units, so the contour thickens with the zoom rather than staying a
 * hairline. The narrowest gap in the mark is 23 units (stem to foot); much
 * above 18 and the strokes close it up.
 */
export const MARK_STROKE = 12

/**
 * Width of the glyph at the animation's resting stop, in CSS pixels. Chosen
 * against a 390px viewport: it holds the centre without crowding it, and the
 * notch stays legible.
 */
export const MARK_REST_PX = 96

/** One full cycle. Matches the merchant app's splash. */
export const SPLASH_LOOP_MS = 2000

/**
 * The merchant app's curve, to the stop: a dot, a pop to readable size, a hold
 * there, then an acceleration past the viewer and out. `scale` is relative to
 * the resting stop, so 80 means eighty times MARK_REST_PX.
 */
export const SPLASH_STOPS = [
  { at: 0, scale: 0.02, opacity: 0 },
  { at: 5, scale: 1, opacity: 1 },
  { at: 40, scale: 1.2, opacity: 1 },
  { at: 70, scale: 10, opacity: 1 },
  { at: 90, scale: 60, opacity: 1 },
  { at: 100, scale: 80, opacity: 0 },
] as const

/** The stop the mark rests at, as a percentage — where reduced motion parks it. */
export const SPLASH_REST_AT = SPLASH_STOPS[1].at

/**
 * Why this is drawn on a canvas rather than being an element the browser
 * animates for us — the third answer to the same question, and the first that
 * is actually right.
 *
 * Animating an SVG element's `width` re-rasterises it every frame, which is
 * correct in principle and hopeless in practice: at the late stops the element
 * is thousands of pixels across, and a phone cannot repaint that sixty times a
 * second. Animating `transform` instead hands the work to the compositor and is
 * perfectly smooth, but a compositor scales one rasterisation — so the mark is
 * only as sharp as the size it happened to be rasterised at, and past that it
 * is a stretched bitmap.
 *
 * Both are bitmap problems. A canvas has neither, because the surface is always
 * exactly the size of the screen and the path is re-transformed and re-stroked
 * into it each frame. Nothing is ever magnified: at every scale the edges are
 * solved at device resolution, the way a glyph is. The per-frame cost is a few
 * dozen line segments clipped to the viewport, which is a fraction of what
 * repainting a 5760px element costs, and it does not grow as the mark does.
 */
export interface SplashFrame {
  /** Multiple of MARK_REST_PX. */
  scale: number
  opacity: number
}

/** `ease-in-out`, near enough, and monotonic — matching the CSS this replaced. */
function easeInOut(u: number): number {
  return u * u * (3 - 2 * u)
}

/**
 * Where the animation is `elapsedMs` after it began. Loops, and tolerates a
 * negative or non-finite elapsed — one of its inputs is a clock difference, and
 * a suspended webview or a stamp from a previous document can produce either.
 */
export function splashFrameAt(elapsedMs: number, loopMs: number = SPLASH_LOOP_MS): SplashFrame {
  const first = SPLASH_STOPS[0]!
  const last = SPLASH_STOPS[SPLASH_STOPS.length - 1]!
  if (!Number.isFinite(elapsedMs) || !Number.isFinite(loopMs) || loopMs <= 0) {
    return { scale: first.scale, opacity: first.opacity }
  }

  const pct = ((((elapsedMs % loopMs) + loopMs) % loopMs) / loopMs) * 100

  for (let i = 1; i < SPLASH_STOPS.length; i++) {
    const a = SPLASH_STOPS[i - 1]!
    const b = SPLASH_STOPS[i]!
    if (pct > b.at) continue
    const span = b.at - a.at
    const u = span === 0 ? 0 : easeInOut((pct - a.at) / span)
    return {
      scale: a.scale + (b.scale - a.scale) * u,
      opacity: a.opacity + (b.opacity - a.opacity) * u,
    }
  }
  return { scale: last.scale, opacity: last.opacity }
}

export interface SplashSurface {
  /** CSS pixels. */
  width: number
  height: number
  /** Backing-store ratio already applied to the canvas' width/height. */
  dpr: number
  /** Anything CSS accepts; the caller passes the palette's foreground. */
  stroke: string
}

/**
 * Draw one frame. Strokes only — the mark's interior is the page's own black,
 * so filling it would be a no-op that costs a second pass over every pixel.
 */
export function drawSplashFrame(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  surface: SplashSurface,
  frame: SplashFrame,
): void {
  const { width, height, dpr } = surface

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width * dpr, height * dpr)
  if (frame.opacity <= 0) return

  // Glyph units → CSS pixels, then CSS pixels → device pixels.
  const unit = (MARK_REST_PX / MARK_BOX_W) * frame.scale
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.translate(width / 2, height / 2)
  ctx.scale(unit, unit)
  ctx.translate(-MARK_BOX_W / 2, -MARK_BOX_H / 2)

  // lineWidth is in the current units, so the contour thickens with the mark.
  ctx.lineWidth = MARK_STROKE
  ctx.lineJoin = 'miter'
  ctx.miterLimit = 4
  ctx.strokeStyle = surface.stroke
  ctx.globalAlpha = Math.min(1, Math.max(0, frame.opacity))
  ctx.stroke(path)
}

/** Cap the backing store: past 3× the gain is invisible and the fill cost is not. */
export const MAX_DPR = 3

/** The boot splash's root element, and the timestamp it leaves behind. */
export const BOOT_ELEMENT_ID = 'mv-boot'
export const BOOT_STAMP_KEY = '__mvSplashT0'

/**
 * How far into the loop `AppSplash` should start, or null to start from the
 * beginning.
 *
 * The presence of the boot element is the question being asked, and it is the
 * right one: "is there a splash on screen right now that I am taking over
 * from?". On a cold start there is, and picking up its phase is what keeps the
 * handover invisible. On a later visit to `/` — a client returning from
 * `/join`, say — there is not, and the animation should simply begin.
 *
 * Call this from `setup`, not from `onMounted`. Nuxt removes the boot element
 * on `app:suspense:resolve`, and `setup` is the last point that is
 * unambiguously before that; reading it later would make correctness depend on
 * the order of two lifecycle hooks.
 */
export function adoptBootPhase(doc: Document, now: number, stamp: unknown): number | null {
  if (!doc.getElementById(BOOT_ELEMENT_ID)) return null
  if (typeof stamp !== 'number' || !Number.isFinite(stamp)) return null
  const elapsed = now - stamp
  return Number.isFinite(elapsed) ? elapsed : null
}

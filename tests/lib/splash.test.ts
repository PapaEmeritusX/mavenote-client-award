import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BOOT_ELEMENT_ID,
  MARK_BOX_H,
  MARK_BOX_W,
  MARK_PATH,
  MARK_REST_PX,
  MARK_STROKE,
  MAX_DPR,
  SPLASH_LOOP_MS,
  SPLASH_STOPS,
  adoptBootPhase,
  splashFrameAt,
} from '~/lib/splash'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8')

const BOOT = read('../../app/spa-loading-template.html')
const LIB = read('../../app/lib/splash.ts')
const MAIN_CSS = read('../../app/assets/css/main.css')

// ── the mark ─────────────────────────────────────────────────────────────

type Point = [number, number]

/** Enough of an SVG path parser for the four straight-edged subpaths we ship. */
function subpaths(d: string): Point[][] {
  const out: Point[][] = []
  let current: Point[] = []
  let x = 0
  let y = 0

  for (const token of d.match(/[MHVLZ][^MHVLZ]*/gi) ?? []) {
    const nums = (token.slice(1).match(/-?[\d.]+/g) ?? []).map(Number)
    switch (token[0]!.toUpperCase()) {
      case 'M':
        if (current.length) out.push(current)
        ;[x, y] = [nums[0]!, nums[1]!]
        current = [[x, y]]
        break
      case 'L':
        ;[x, y] = [nums[0]!, nums[1]!]
        current.push([x, y])
        break
      case 'H':
        x = nums[0]!
        current.push([x, y])
        break
      case 'V':
        y = nums[0]!
        current.push([x, y])
        break
      case 'Z':
        if (current.length) out.push(current)
        current = []
        break
    }
  }
  if (current.length) out.push(current)
  return out
}

describe('the mark', () => {
  const shapes = subpaths(MARK_PATH)

  it('is four closed subpaths', () => {
    expect(shapes).toHaveLength(4)
    for (const shape of shapes) expect(shape.length).toBeGreaterThanOrEqual(4)
  })

  /**
   * The whole mark is built from verticals, horizontals and true 45° diagonals
   * — that is what makes the traced coordinates exact rather than sampled. An
   * edge that is merely close to 45° means someone rounded a vertex.
   */
  it('has no edge that is not axis-aligned or exactly 45°', () => {
    for (const [i, shape] of shapes.entries()) {
      for (let j = 0; j < shape.length; j++) {
        const [x1, y1] = shape[j]!
        const [x2, y2] = shape[(j + 1) % shape.length]!
        const dx = x2 - x1
        const dy = y2 - y1
        const straight = dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)
        expect(straight, `subpath ${i} edge ${j} runs ${dx} × ${dy}`).toBe(true)
        expect(dx !== 0 || dy !== 0, `subpath ${i} edge ${j} has no length`).toBe(true)
      }
    }
  })

  it('fills the declared box exactly', () => {
    const points = shapes.flat()
    expect(Math.min(...points.map((p) => p[0]))).toBe(0)
    expect(Math.max(...points.map((p) => p[0]))).toBe(MARK_BOX_W)
    expect(Math.min(...points.map((p) => p[1]))).toBe(0)
    expect(Math.max(...points.map((p) => p[1]))).toBe(MARK_BOX_H)
  })

  /**
   * The stroke is centred and mitred, so it hangs outside the box by
   * (stroke / 2) / sin(θ / 2) at the sharpest corner, which is 45°. Nothing
   * clips it — the canvas is the viewport — but the mark is centred on the box,
   * so an asymmetric overhang would sit it slightly off centre. It is
   * symmetric, and this is what keeps it so.
   */
  it('overhangs its box symmetrically', () => {
    const points = shapes.flat()
    const left = Math.min(...points.map((p) => p[0]))
    const right = MARK_BOX_W - Math.max(...points.map((p) => p[0]))
    expect(left).toBe(right)
    expect(MARK_STROKE).toBeLessThan(23) // the narrowest gap in the mark
  })
})

// ── the curve ────────────────────────────────────────────────────────────

describe('splashFrameAt', () => {
  it('lands exactly on every declared stop', () => {
    // The 100% stop is excluded deliberately: at exactly one loop length the
    // cycle has already wrapped, and returning the opening dot there is the
    // correct behaviour, not a rounding slip. It is checked below instead.
    for (const stop of SPLASH_STOPS.filter((s) => s.at < 100)) {
      const frame = splashFrameAt((stop.at / 100) * SPLASH_LOOP_MS)
      expect(frame.scale, `scale at ${stop.at}%`).toBeCloseTo(stop.scale, 6)
      expect(frame.opacity, `opacity at ${stop.at}%`).toBeCloseTo(stop.opacity, 6)
    }
  })

  it('reaches the last stop in the instant before it wraps', () => {
    const last = SPLASH_STOPS[SPLASH_STOPS.length - 1]!
    const frame = splashFrameAt(SPLASH_LOOP_MS - 0.001)
    expect(frame.scale).toBeCloseTo(last.scale, 2)
    expect(frame.opacity).toBeCloseTo(last.opacity, 4)
  })

  it('only ever grows, within a cycle', () => {
    let previous = -Infinity
    for (let ms = 0; ms < SPLASH_LOOP_MS; ms += 10) {
      const { scale } = splashFrameAt(ms)
      expect(scale, `scale went backwards at ${ms}ms`).toBeGreaterThanOrEqual(previous)
      previous = scale
    }
  })

  it('loops', () => {
    expect(splashFrameAt(700)).toEqual(splashFrameAt(700 + SPLASH_LOOP_MS))
    expect(splashFrameAt(700)).toEqual(splashFrameAt(700 + SPLASH_LOOP_MS * 5))
  })

  /**
   * `elapsed` is a clock difference, and a suspended webview or a stamp from a
   * previous document can make it negative or absurd. A negative modulo would
   * otherwise put the mark at a scale it never reaches going forwards.
   */
  it('survives a clock that misbehaves', () => {
    expect(splashFrameAt(-300)).toEqual(splashFrameAt(SPLASH_LOOP_MS - 300))
    expect(splashFrameAt(Number.NaN)).toEqual({ scale: SPLASH_STOPS[0].scale, opacity: 0 })
    expect(splashFrameAt(Number.POSITIVE_INFINITY)).toEqual({
      scale: SPLASH_STOPS[0].scale,
      opacity: 0,
    })
    expect(splashFrameAt(500, 0)).toEqual({ scale: SPLASH_STOPS[0].scale, opacity: 0 })
  })
})

// ── the copy that cannot import ──────────────────────────────────────────

/**
 * `app/spa-loading-template.html` is inlined into the initial HTML and cannot
 * import anything, so its path, curve, easing and colours are copies. These are
 * the pins that stop them drifting: without them the splash would hand over to
 * a subtly different animation and nothing would fail.
 */
describe('the boot template', () => {
  it('draws the same mark', () => {
    expect(BOOT).toContain(`'${MARK_PATH}'`)
  })

  it('carries the id AppSplash looks for', () => {
    expect(BOOT).toContain(`id="${BOOT_ELEMENT_ID}"`)
  })

  it('uses the same geometry and timing constants', () => {
    expect(BOOT).toContain(`BOX_W = ${MARK_BOX_W}`)
    expect(BOOT).toContain(`BOX_H = ${MARK_BOX_H}`)
    expect(BOOT).toContain(`STROKE = ${MARK_STROKE}`)
    expect(BOOT).toContain(`REST = ${MARK_REST_PX}`)
    expect(BOOT).toContain(`LOOP = ${SPLASH_LOOP_MS}`)
    expect(BOOT).toContain(`MAX_DPR = ${MAX_DPR}`)
  })

  it('runs the same curve', () => {
    const literal = BOOT.match(/var STOPS = (\[\[[^\]]*\][^;]*\])/)?.[1]
    expect(literal, 'no STOPS array found in the boot template').toBeTruthy()
    const parsed = JSON.parse(literal!) as [number, number, number][]
    expect(parsed).toEqual(SPLASH_STOPS.map((s) => [s.at, s.scale, s.opacity]))
  })

  /** Two easings that disagree would drift apart mid-loop, not at the stops. */
  it('eases the same way', () => {
    const squash = (s: string) => s.replace(/\s+/g, '')
    expect(squash(BOOT)).toContain(squash('q * q * (3 - 2 * q)'))
    expect(squash(LIB)).toContain(squash('u * u * (3 - 2 * u)'))
  })

  /**
   * The one file allowed literal hex, because no stylesheet is guaranteed to
   * have applied when it paints. Which makes it the one file that can fall out
   * of step with the palette.
   */
  it('uses the palette’s own colours', () => {
    const token = (name: string) => MAIN_CSS.match(new RegExp(`${name}:\\s*(#[0-9a-f]{3,8});`))?.[1]
    const bg = token('--color-bg')
    const fg = token('--color-fg')
    const subtle = token('--color-fg-subtle')
    expect([bg, fg, subtle].every(Boolean), 'palette tokens not found in main.css').toBe(true)

    expect(BOOT).toContain(`background: ${bg};`)
    expect(BOOT).toContain(`strokeStyle = '${fg}'`)
    expect(BOOT).toContain(`color: ${subtle};`)
  })

  /** Both surfaces show the footer, and neither hardcodes the year. */
  it('shows the footer without freezing the year', () => {
    expect(BOOT).toContain('mavenote.com')
    expect(BOOT).toContain('new Date().getFullYear()')
    const vue = read('../../app/components/AppSplash.vue')
    expect(vue).toContain('mavenote.com')
    expect(vue).toContain('new Date().getFullYear()')
  })

  it('still stands still when motion is unwelcome', () => {
    expect(BOOT).toContain('prefers-reduced-motion: reduce')
  })
})

// ── handing over ─────────────────────────────────────────────────────────

describe('adoptBootPhase', () => {
  function docWith(id?: string): Document {
    const doc = document.implementation.createHTMLDocument()
    if (id) {
      const el = doc.createElement('div')
      el.id = id
      doc.body.appendChild(el)
    }
    return doc
  }

  it('picks up where the boot splash had got to', () => {
    expect(adoptBootPhase(docWith(BOOT_ELEMENT_ID), 1700, 500)).toBe(1200)
  })

  it('starts fresh when there is no boot splash on screen', () => {
    // A client coming back to `/` from `/join`: the stamp is still on window,
    // but it belongs to a splash that ended long ago.
    expect(adoptBootPhase(docWith(), 90_000, 500)).toBeNull()
  })

  it('starts fresh when the stamp is missing or not a usable number', () => {
    expect(adoptBootPhase(docWith(BOOT_ELEMENT_ID), 1700, undefined)).toBeNull()
    expect(adoptBootPhase(docWith(BOOT_ELEMENT_ID), 1700, '500')).toBeNull()
    expect(adoptBootPhase(docWith(BOOT_ELEMENT_ID), 1700, Number.NaN)).toBeNull()
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useHorizontalSwipe } from '~/composables/useHorizontalSwipe'
import { EDGE_THRESHOLD_PERCENT } from '~/lib/swipeNav'

const WIDTH = 400
const EDGE = WIDTH * EDGE_THRESHOLD_PERCENT
/** Comfortably inside the live area, so the edge guard is not what is under test. */
const MIDDLE = WIDTH / 2

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: WIDTH, configurable: true })
})

const start = (clientX: number, clientY = 300): TouchEvent =>
  ({ touches: [{ clientX, clientY }] }) as unknown as TouchEvent

const end = (clientX: number, clientY = 300): TouchEvent =>
  ({ changedTouches: [{ clientX, clientY }] }) as unknown as TouchEvent

function swipe() {
  const onLeft = vi.fn()
  const onRight = vi.fn()
  return { ...useHorizontalSwipe(onLeft, onRight), onLeft, onRight }
}

describe('useHorizontalSwipe', () => {
  it('calls onLeft for a leftward drag', () => {
    const s = swipe()
    s.onTouchStart(start(MIDDLE))
    s.onTouchEnd(end(MIDDLE - 120))
    expect(s.onLeft).toHaveBeenCalledOnce()
    expect(s.onRight).not.toHaveBeenCalled()
  })

  it('calls onRight for a rightward drag', () => {
    const s = swipe()
    s.onTouchStart(start(MIDDLE))
    s.onTouchEnd(end(MIDDLE + 120))
    expect(s.onRight).toHaveBeenCalledOnce()
    expect(s.onLeft).not.toHaveBeenCalled()
  })

  it('ignores a drag too short to be deliberate', () => {
    const s = swipe()
    s.onTouchStart(start(MIDDLE))
    s.onTouchEnd(end(MIDDLE - 20))
    expect(s.onLeft).not.toHaveBeenCalled()
    expect(s.onRight).not.toHaveBeenCalled()
  })

  /**
   * The one that matters in a list: a thumb arcs while scrolling, so a long
   * vertical drag with sideways drift must not change tab.
   */
  it('ignores a scroll that drifted sideways', () => {
    const s = swipe()
    s.onTouchStart(start(MIDDLE, 500))
    s.onTouchEnd(end(MIDDLE - 70, 200))
    expect(s.onLeft).not.toHaveBeenCalled()
    expect(s.onRight).not.toHaveBeenCalled()
  })

  it('still fires on a mostly-horizontal drag with slight vertical drift', () => {
    const s = swipe()
    s.onTouchStart(start(MIDDLE, 300))
    s.onTouchEnd(end(MIDDLE - 150, 320))
    expect(s.onLeft).toHaveBeenCalledOnce()
  })

  /**
   * The screen edges belong to plugins/edge-swipe.client.ts, which uses them for
   * back and exit. A gesture starting there must not also change tab.
   */
  it('yields the left edge to the back gesture', () => {
    const s = swipe()
    s.onTouchStart(start(EDGE - 1))
    s.onTouchEnd(end(EDGE - 1 + 150))
    expect(s.onRight).not.toHaveBeenCalled()
  })

  it('yields the right edge too', () => {
    const s = swipe()
    s.onTouchStart(start(WIDTH - EDGE + 1))
    s.onTouchEnd(end(WIDTH - EDGE + 1 - 150))
    expect(s.onLeft).not.toHaveBeenCalled()
  })

  it('does nothing on a lift-off with no matching start', () => {
    const s = swipe()
    s.onTouchEnd(end(MIDDLE - 200))
    expect(s.onLeft).not.toHaveBeenCalled()
    expect(s.onRight).not.toHaveBeenCalled()
  })

  it('does not fire twice off one start', () => {
    const s = swipe()
    s.onTouchStart(start(MIDDLE))
    s.onTouchEnd(end(MIDDLE - 120))
    s.onTouchEnd(end(MIDDLE - 120))
    expect(s.onLeft).toHaveBeenCalledOnce()
  })
})

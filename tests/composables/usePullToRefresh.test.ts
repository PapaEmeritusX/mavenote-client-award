import { describe, it, expect, vi } from 'vitest'
import { usePullToRefresh, PULL_TRIGGER_PX, startsInsideNestedScroller } from '~/composables/usePullToRefresh'

/**
 * The pull is damped, so the finger travels further than the indicator. These
 * work in finger-pixels and let the composable apply its own damping.
 */
const FINGER_PAST_TRIGGER = PULL_TRIGGER_PX * 2 + 20
const FINGER_SHORT_OF_TRIGGER = PULL_TRIGGER_PX

function touchAt(clientY: number): TouchEvent {
  return {
    touches: [{ clientY }],
    preventDefault: vi.fn(),
  } as unknown as TouchEvent
}

/** A stand-in scroller whose scrollTop the test drives directly. */
function scrollerAt(scrollTop: number) {
  return { scrollTop } as HTMLElement
}

describe('usePullToRefresh', () => {
  it('refreshes when the pull passes the trigger', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined)
    const pull = usePullToRefresh(() => scrollerAt(0), onRefresh)

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER))
    expect(pull.armed.value).toBe(true)
    expect(pull.visible.value).toBe(true)

    await pull.onTouchEnd()
    expect(onRefresh).toHaveBeenCalledOnce()
    expect(pull.refreshing.value).toBe(false)
  })

  it('does not refresh on a pull that stops short', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined)
    const pull = usePullToRefresh(() => scrollerAt(0), onRefresh)

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_SHORT_OF_TRIGGER))
    expect(pull.armed.value).toBe(false)

    await pull.onTouchEnd()
    expect(onRefresh).not.toHaveBeenCalled()
    expect(pull.visible.value).toBe(false)
  })

  it('ignores a gesture that does not begin at the top', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined)
    const pull = usePullToRefresh(() => scrollerAt(120), onRefresh)

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER))
    await pull.onTouchEnd()

    expect(onRefresh).not.toHaveBeenCalled()
    expect(pull.visible.value).toBe(false)
  })

  it('abandons the pull if the content scrolls away from the top mid-gesture', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined)
    let scrollTop = 0
    const pull = usePullToRefresh(() => scrollerAt(scrollTop), onRefresh)

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER))
    expect(pull.armed.value).toBe(true)

    scrollTop = 40
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER + 40))

    expect(pull.visible.value).toBe(false)
    await pull.onTouchEnd()
    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('abandons an upward drag rather than half-owning it', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined)
    const pull = usePullToRefresh(() => scrollerAt(0), onRefresh)

    pull.onTouchStart(touchAt(100))
    pull.onTouchMove(touchAt(40))

    expect(pull.visible.value).toBe(false)
    await pull.onTouchEnd()
    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('preventDefaults a real pull, so the content cannot rubber-band', () => {
    const pull = usePullToRefresh(() => scrollerAt(0), vi.fn().mockResolvedValue(undefined))
    const move = touchAt(FINGER_PAST_TRIGGER)

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(move)

    expect(move.preventDefault).toHaveBeenCalled()
  })

  it('starts no second refresh while one is in flight', async () => {
    let release!: () => void
    const onRefresh = vi.fn(() => new Promise<void>((resolve) => (release = resolve)))
    const pull = usePullToRefresh(() => scrollerAt(0), onRefresh)

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER))
    const first = pull.onTouchEnd()
    expect(pull.refreshing.value).toBe(true)

    // A second gesture during the refresh is refused at the start.
    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER))
    await pull.onTouchEnd()
    expect(onRefresh).toHaveBeenCalledOnce()

    release()
    await first
    expect(pull.refreshing.value).toBe(false)
  })

  it('releases the indicator when the refresh throws', async () => {
    const onRefresh = vi.fn().mockRejectedValue(new Error('network'))
    const pull = usePullToRefresh(() => scrollerAt(0), onRefresh)

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER))

    // Left spinning forever would be the failure worth catching.
    await expect(pull.onTouchEnd()).rejects.toThrow('network')
    expect(pull.refreshing.value).toBe(false)
  })

  it('holds the indicator at the trigger point while refreshing', async () => {
    let release!: () => void
    const pull = usePullToRefresh(
      () => scrollerAt(0),
      () => new Promise<void>((resolve) => (release = resolve)),
    )

    pull.onTouchStart(touchAt(0))
    pull.onTouchMove(touchAt(FINGER_PAST_TRIGGER))
    const running = pull.onTouchEnd()

    expect(pull.offset.value).toBe(PULL_TRIGGER_PX)
    expect(pull.visible.value).toBe(true)

    release()
    await running
    expect(pull.visible.value).toBe(false)
  })
})

/**
 * A dropdown panel inside the page scroller has its own `overflow-y: auto`.
 * Without this the pull owned every downward drag that began while the page was
 * at the top — including one inside that panel, which it then `preventDefault`ed,
 * leaving the option list unscrollable.
 */
describe('startsInsideNestedScroller', () => {
  function build() {
    const scroller = document.createElement('div')
    const panel = document.createElement('div')
    const option = document.createElement('button')
    panel.appendChild(option)
    scroller.appendChild(panel)
    document.body.appendChild(scroller)
    return { scroller, panel, option }
  }

  const makeScrollable = (el: HTMLElement, scrollHeight: number, clientHeight: number) => {
    el.style.overflowY = 'auto'
    Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true })
    Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true })
  }

  it('claims a gesture that began inside a panel with room to scroll', () => {
    const { scroller, panel, option } = build()
    makeScrollable(panel, 400, 200)
    expect(startsInsideNestedScroller(option, scroller)).toBe(true)
    expect(startsInsideNestedScroller(panel, scroller)).toBe(true)
  })

  /** An `overflow-y: auto` box whose content fits is not a scroller. */
  it('ignores a panel whose content fits', () => {
    const { scroller, panel, option } = build()
    makeScrollable(panel, 200, 200)
    expect(startsInsideNestedScroller(option, scroller)).toBe(false)
  })

  it('ignores a plain element with no overflow of its own', () => {
    const { scroller, panel, option } = build()
    Object.defineProperty(panel, 'scrollHeight', { value: 400, configurable: true })
    Object.defineProperty(panel, 'clientHeight', { value: 200, configurable: true })
    expect(startsInsideNestedScroller(option, scroller)).toBe(false)
  })

  /** The scroller itself is where the pull belongs, so the walk stops there. */
  it('does not count the pull scroller itself', () => {
    const { scroller } = build()
    makeScrollable(scroller, 4000, 800)
    expect(startsInsideNestedScroller(scroller, scroller)).toBe(false)
  })

  /**
   * The map. It is `overflow: hidden`, so it is not a scroller and none of the
   * checks above see it — but every pixel of it is a drag target, and a downward
   * pan on it must move the map rather than pull the page into a refresh.
   */
  it('claims a gesture that began inside something marked data-vaul-no-drag', () => {
    const { scroller, panel, option } = build()
    panel.setAttribute('data-vaul-no-drag', '')
    expect(startsInsideNestedScroller(option, scroller)).toBe(true)
    expect(startsInsideNestedScroller(panel, scroller)).toBe(true)
  })

  it('leaves the rest of the page pullable', () => {
    const { scroller, panel, option } = build()
    const sibling = document.createElement('div')
    scroller.appendChild(sibling)
    panel.setAttribute('data-vaul-no-drag', '')
    expect(startsInsideNestedScroller(sibling, scroller)).toBe(false)
    expect(startsInsideNestedScroller(option, scroller)).toBe(true)
  })

  it('is false with nothing to walk', () => {
    const { scroller } = build()
    expect(startsInsideNestedScroller(null, scroller)).toBe(false)
    expect(startsInsideNestedScroller(document.createElement('div'), null)).toBe(false)
  })
})

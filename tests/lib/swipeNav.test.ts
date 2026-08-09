import { describe, it, expect, vi } from 'vitest'
import { swipeModeFor, SWIPE_ROOT_PATHS,
  registerSwipeBackHandler,
  dispatchSwipeBack,
} from '~/lib/swipeNav'

describe('swipeModeFor', () => {
  it.each([...SWIPE_ROOT_PATHS])('exits from the root route %s', (path) => {
    expect(swipeModeFor(path)).toBe('exit')
  })

  it('goes back from a shop page', () => {
    expect(swipeModeFor('/shop/1111-2222')).toBe('back')
  })

  it('goes back from the booking confirmation', () => {
    expect(swipeModeFor('/shop/1111-2222/book')).toBe('back')
  })

  it('goes back from the legal pages, which are reached from elsewhere', () => {
    expect(swipeModeFor('/terms')).toBe('back')
    expect(swipeModeFor('/privacy')).toBe('back')
  })

  it('treats a trailing slash as the same route', () => {
    expect(swipeModeFor('/join/')).toBe('exit')
    expect(swipeModeFor('/appointments/')).toBe('exit')
  })

  it('does not mistake a prefix for a root', () => {
    // /joinery is not /join.
    expect(swipeModeFor('/joinery')).toBe('back')
  })
})

/**
 * The confirmation screen registers a handler that only claims the gesture once
 * a booking exists. Both halves matter, so both are pinned: before it exists the
 * page must stay out of the way entirely, or a client who changes their mind
 * mid-form can no longer get back to the picker.
 */
describe('a page handler that is conditional on its own state', () => {
  it('leaves the gesture alone while its condition is unmet', () => {
    const layout = vi.fn(() => true)
    let booked = false
    const stopLayout = registerSwipeBackHandler(layout)
    const stopPage = registerSwipeBackHandler(() => (booked ? true : false))

    dispatchSwipeBack()
    expect(layout).toHaveBeenCalledTimes(1)

    booked = true
    dispatchSwipeBack()
    // The page consumed it; the layout never saw the second gesture.
    expect(layout).toHaveBeenCalledTimes(1)

    stopPage()
    stopLayout()
  })

  it('hands the gesture back once it unregisters', () => {
    const layout = vi.fn(() => true)
    const stopLayout = registerSwipeBackHandler(layout)
    const stopPage = registerSwipeBackHandler(() => true)

    dispatchSwipeBack()
    expect(layout).not.toHaveBeenCalled()

    stopPage()
    dispatchSwipeBack()
    expect(layout).toHaveBeenCalledTimes(1)

    stopLayout()
  })
})

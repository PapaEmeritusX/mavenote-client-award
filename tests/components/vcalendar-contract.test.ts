import { describe, it, expect, beforeAll } from 'vitest'
import { mount } from '@vue/test-utils'
import { Calendar } from 'v-calendar'

/**
 * Pins the one v-calendar behaviour BookingCalendar depends on.
 *
 * The calendar used to swallow the first `did-move`, on the stated assumption
 * that v-calendar fires one on mount and that emitting it would make the
 * parent refetch the month it had just fetched. That assumption is false: the
 * event is emitted from exactly one place, inside `move()`, and only when the
 * target page differs from the current one — mount goes through `refreshPages`
 * directly and emits nothing. So the guard ate the user's *first real* month
 * change, the parent never fetched, and the next month rendered as if nothing
 * were available. The second switch worked, which is what made it look
 * intermittent.
 *
 * Kept as a test rather than a comment because the fix is a deletion: there is
 * no longer any code carrying the assumption, and a v-calendar upgrade that
 * started emitting on mount would silently reintroduce a duplicate fetch on
 * every visit instead.
 */
describe('v-calendar did-move contract', () => {
  beforeAll(() => {
    // v-calendar's Popover observes its own size on mount; jsdom has no
    // ResizeObserver, and the resulting unhandled rejection would otherwise
    // make this file noisy enough to hide a real failure.
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  it('does not emit did-move on mount', () => {
    const wrapper = mount(Calendar)
    expect(wrapper.emitted('did-move')).toBeUndefined()
  })
})

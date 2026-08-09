import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ClampedText from '~/components/ClampedText.vue'

/**
 * jsdom lays nothing out, so `scrollHeight` and `clientHeight` are both 0 and
 * the component would always decide "no overflow". These stub the two heights
 * the measurement reads, which is the whole of its logic.
 */
function withHeights(scroll: number, client: number) {
  const proto = window.HTMLElement.prototype
  vi.spyOn(proto, 'scrollHeight', 'get').mockReturnValue(scroll)
  vi.spyOn(proto, 'clientHeight', 'get').mockReturnValue(client)
}

const mountText = (text: string, lines?: 2 | 3 | 4) =>
  mount(ClampedText, { props: lines ? { text, lines } : { text } })

describe('ClampedText', () => {
  it('offers no toggle for text that already fits', async () => {
    withHeights(40, 40)
    const wrapper = mountText('Короткая строка')
    await nextTick()
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('offers one when the text is taller than its clamp', async () => {
    withHeights(200, 60)
    const wrapper = mountText('Очень длинное описание салона…')
    await nextTick()
    expect(wrapper.find('button').text()).toBe('common.more')
  })

  it('unclamps on tap and offers the way back', async () => {
    withHeights(200, 60)
    const wrapper = mountText('Очень длинное описание салона…')
    await nextTick()

    expect(wrapper.find('p').classes()).toContain('line-clamp-3')
    await wrapper.find('button').trigger('click')

    expect(wrapper.find('p').classes()).not.toContain('line-clamp-3')
    expect(wrapper.find('button').text()).toBe('common.less')
  })

  /**
   * Interpolating the count would produce a class name Tailwind never sees when
   * it scans the source, so the utility would not exist in the stylesheet and
   * the text would silently render unclamped.
   */
  it('uses a literal clamp class for every allowed line count', async () => {
    withHeights(200, 60)
    for (const lines of [2, 3, 4] as const) {
      const wrapper = mountText('…', lines)
      await nextTick()
      expect(wrapper.find('p').classes()).toContain(`line-clamp-${lines}`)
    }
  })

  it('keeps the master’s own line breaks', async () => {
    withHeights(40, 40)
    const wrapper = mountText('Стрижки\nМаникюр')
    await nextTick()
    expect(wrapper.find('p').classes()).toContain('whitespace-pre-line')
    expect(wrapper.find('p').text()).toContain('Маникюр')
  })

  /** Escaped by Vue, never rendered — the field is documented as plain text. */
  it('renders markup in the description as text', async () => {
    withHeights(40, 40)
    const wrapper = mountText('<b>Скидка</b>')
    await nextTick()
    expect(wrapper.find('p').html()).not.toContain('<b>')
    expect(wrapper.text()).toContain('<b>Скидка</b>')
  })
})

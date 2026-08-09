import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import Checkbox from '~/components/ui/checkbox/Checkbox.vue'

/**
 * The only component test in the suite. It exists because the terms gate on
 * /onboarding depends on reka-ui's checkbox contract, which is easy to get
 * subtly wrong: the model is `boolean | 'indeterminate' | null`, so a
 * truthiness check would accept 'indeterminate' as acceptance.
 *
 * Note the click target. CheckboxRoot renders a fragment — the button plus a
 * conditional hidden form input — so `wrapper.trigger('click')` on the
 * component root silently does nothing. The event has to go to the element.
 */
describe('Checkbox', () => {
  it('emits the new value when the box is clicked', async () => {
    const wrapper = mount(Checkbox, { props: { modelValue: false } })
    await wrapper.find('[role="checkbox"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[true]])
  })

  it('reflects a controlled value back into data-state', async () => {
    const wrapper = mount(Checkbox, {
      props: {
        modelValue: false as boolean,
        'onUpdate:modelValue': (v: unknown) => wrapper.setProps({ modelValue: v as boolean }),
      },
    })
    await wrapper.find('[role="checkbox"]').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.props('modelValue')).toBe(true)
    expect(wrapper.find('[role="checkbox"]').attributes('data-state')).toBe('checked')
  })

  it('exposes indeterminate as its own state, which is truthy but not acceptance', () => {
    const wrapper = mount(Checkbox, { props: { modelValue: 'indeterminate' } })

    expect(wrapper.find('[role="checkbox"]').attributes('data-state')).toBe('indeterminate')
    // Why the submit gate compares against `true` rather than testing
    // truthiness: this value would pass a naive `if (accepted)`.
    expect(Boolean('indeterminate')).toBe(true)
  })
})

import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import AppointmentCard from '~/components/AppointmentCard.vue'
import type { ClientAppointment } from '~/types/api/client'

/**
 * `stamp()` renders "booked on" and "edited on" in the same shape the
 * appointment's own line uses — "27 июля, 14:30" — and they used to carry its
 * colour and size too. Three timestamps of identical weight on one open card,
 * distinguished only by a label, is a card whose client can read when they
 * booked as when they are due.
 *
 * These assert the separation rather than an exact look: the appointment's
 * when-line has to stay emphasised, and the two record-keeping stamps have to
 * stay at the quietest weight the palette has. A restyle that collapses that
 * distinction fails here, which is the point.
 */

const appointment: ClientAppointment = {
  appointmentId: 1,
  confirmationCode: 'A1B2C3',
  status: 'CONFIRMED',
  shopExternalId: 'abc-123',
  shopPublicCode: '19064167',
  shopName: 'Салон',
  date: { year: 2026, month: 7, day: 30 },
  startTime: { hour: 14, minute: 30 },
  endTime: { hour: 15, minute: 15 },
  totalDurationMinutes: 45,
  totalPrice: 89000,
  services: [{ variantId: 320, variantName: 'Маникюр', price: 89000, durationMinutes: 45 }],
  notes: null,
  cancellationReason: null,
  canCancel: true,
  canReschedule: true,
  reschedulesRemaining: 1,
  maxReschedules: 3,
  cancelDeadline: null,
  rescheduleDeadline: null,
  timezone: 'Asia/Tashkent',
  // Booked on the 27th, moved on the 28th — both different from the 30th above,
  // so a stamp leaking into the wrong slot is visible rather than coincidental.
  createdAt: { date: { year: 2026, month: 7, day: 27 }, time: { hour: 9, minute: 5 } },
  updatedAt: { date: { year: 2026, month: 7, day: 28 }, time: { hour: 18, minute: 40 } },
}

function mountCard(over: Partial<ClientAppointment> = {}) {
  return mount(AppointmentCard, {
    props: { appointment: { ...appointment, ...over } },
    global: { stubs: { Button: { template: '<button><slot /></button>' } } },
  })
}

/** The <dd> following the label whose text contains `key`. */
function value(wrapper: ReturnType<typeof mountCard>, key: string) {
  const pair = wrapper.findAll('dl > div').find((d) => d.find('dt').text().includes(key))
  if (!pair) throw new Error(`no term containing "${key}"`)
  return pair.find('dd')
}

/** Open the card — the timestamps live behind the disclosure. */
async function open(wrapper: ReturnType<typeof mountCard>) {
  await wrapper.find('[role="button"][aria-expanded]').trigger('click')
  return wrapper
}

describe('AppointmentCard — a repeated service', () => {
  const thrice: Partial<ClientAppointment> = {
    services: [
      { variantId: 12, variantName: 'Стрижка', price: 50_000, durationMinutes: 45 },
      { variantId: 12, variantName: 'Стрижка', price: 50_000, durationMinutes: 45 },
      { variantId: 12, variantName: 'Стрижка', price: 50_000, durationMinutes: 45 },
    ],
  }

  /**
   * `services[]` is one entry per contract. Rendering it verbatim listed the
   * same service three times AND handed this `v-for` the same `variantId`
   * three times, which is a duplicate-key warning and a mis-patch waiting to
   * happen.
   */
  it('lists it once, not once per contract', () => {
    expect(mountCard(thrice).findAll('ul > li')).toHaveLength(1)
  })

  it('names the quantity beside the service', () => {
    expect(mountCard(thrice).find('ul > li').text().replace(/[\u202f\u00a0]/g, ' ')).toContain(
      'Стрижка × 3',
    )
  })

  it('keys each line uniquely, so repeats cannot collide', () => {
    const items = mountCard(thrice).findAll('ul > li')
    expect(new Set(items.map((li) => li.text())).size).toBe(items.length)
  })

  /** Expanded, the meta is what the line cost: 3 × 45 min and 3 × 50 000. */
  it('extends the per-line duration and price by the quantity', async () => {
    const wrapper = await open(mountCard(thrice))
    const meta = wrapper.find('ul > li span.text-sm').text().replace(/[\u202f\u00a0]/g, ' ')

    expect(meta).toContain('150 000')
    expect(meta).toContain('2 booking.hoursShort 15 booking.minutesShort')
  })

  it('adds no quantity marker to a service booked once', () => {
    expect(mountCard().find('ul > li').text()).not.toContain('×')
  })
})

describe('AppointmentCard', () => {
  it('gives the appointment its own time and date the strongest weight', () => {
    const when = mountCard().findAll('p').find((p) => p.text().includes('14:30'))!
    expect(when.classes()).toContain('text-fg')
    expect(when.classes()).toContain('font-medium')
    // Not the muted half-and-half it used to be — the date is part of the fact.
    expect(when.classes()).not.toContain('text-fg-muted')
  })

  it('keeps the booked-on and edited-on stamps at the quietest weight', async () => {
    const wrapper = await open(mountCard())

    for (const key of ['bookedOn', 'editedOn']) {
      const dd = value(wrapper, key)
      expect(dd.classes()).toContain('text-fg-subtle')
      expect(dd.classes()).toContain('text-xs')
      // Nothing that could let it read as the appointment's own line.
      expect(dd.classes()).not.toContain('text-fg')
      expect(dd.classes()).not.toContain('font-medium')
    }
  })

  /**
   * The confirmation code is the one thing on an open card worth reading aloud,
   * so dimming the timestamps must not have swept it up.
   */
  it('leaves the confirmation code prominent', async () => {
    const wrapper = await open(mountCard())
    expect(value(wrapper, 'confirmationCode').classes()).toContain('text-fg')
  })

  /** An untouched booking has nothing to say about being edited. */
  it('shows no edited-on stamp when nothing was changed', async () => {
    const wrapper = await open(mountCard({ updatedAt: appointment.createdAt }))
    expect(wrapper.text()).not.toContain('editedOn')
  })

  /**
   * fg-subtle is #6e6e6e on #000 — about 3.6:1, under the 4.5:1 normal text is
   * meant to clear. It is fine for a label the eye skips and wrong for the line
   * naming what the client is paying for, which is what it used to carry at
   * 12px. These pin the content of the card above that floor.
   */
  it('sets the service names at reading size and full contrast', () => {
    const name = mountCard().findAll('li > span')[0]!
    expect(name.classes()).toContain('text-fg')
    expect(name.classes()).not.toContain('text-fg-muted')
    expect(mountCard().find('li').classes()).toContain('text-base')
  })

  it('keeps the per-service duration and price above the contrast floor', async () => {
    const wrapper = await open(mountCard())
    const meta = wrapper.findAll('li > span').find((s) => s.text().includes('booking.currency'))!
    expect(meta.classes()).toContain('text-sm')
    expect(meta.classes()).not.toContain('text-fg-subtle')
    expect(meta.classes()).not.toContain('text-xs')
  })

  it("sets the client's own note as prose rather than a caption", async () => {
    const wrapper = await open(mountCard({ notes: 'Пожалуйста, покороче по бокам' }))
    const dd = value(wrapper, 'notes')
    expect(dd.classes()).toContain('text-base')
    expect(dd.classes()).toContain('text-fg')
    expect(dd.classes()).not.toContain('text-fg-muted')
  })

  /**
   * Raising the services must not have flattened the card: the appointment's
   * own line still has to out-rank them, and it does it on weight now that they
   * share a size.
   */
  it('still lets the appointment line lead the services it sits above', () => {
    const wrapper = mountCard()
    const when = wrapper.findAll('p').find((p) => p.text().includes('14:30'))!
    const name = wrapper.findAll('li > span')[0]!
    expect(when.classes()).toContain('font-medium')
    expect(name.classes()).not.toContain('font-medium')
  })
})

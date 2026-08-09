import VCalendar from 'v-calendar'
import 'v-calendar/style.css'

/**
 * Client-only: v-calendar touches window at import time. Its own stylesheet
 * ships light-mode defaults, so components must pass `is-dark` — see
 * docs/keyboard.md is unrelated; the calendar override lives in main.css.
 */
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(VCalendar, {})
})

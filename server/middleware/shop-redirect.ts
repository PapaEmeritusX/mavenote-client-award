import { shopRedirectTarget } from '~/lib/shopCode'

/**
 * Redirect the web booking link into Telegram.
 *
 *   GET app.mavenote.com/19064167  →  302  t.me/<bot>/app?startapp=shop_19064167
 *
 * This is server-side on purpose. The link is opened in an ordinary browser
 * (out of a chat, off a card, from a QR that resolved to a URL), and the point
 * is to hand off to Telegram — booting the SPA first would only flash a splash
 * on the way to leaving the page. Nitro still runs in front of this `ssr: false`
 * app, so the bounce happens before any client code loads, and works with JS
 * disabled.
 *
 * Anything that is not a bare shop reference returns without touching the
 * response, so every real route (`/join`, `/terms`, `/shop/<uuid>`, `/_nuxt/*`,
 * assets) falls through to the SPA. Only GET is redirected — a code path is not
 * a place to POST.
 *
 * The bot comes from runtime config (`NUXT_PUBLIC_CLIENT_BOT`); when it is unset
 * `shopRedirectTarget` returns null and the request falls through, matching the
 * client-side redirects that also cannot leave the browser without it.
 */
export default defineEventHandler((event) => {
  if (event.method !== 'GET') return

  const bot = useRuntimeConfig(event).public.clientBot as string
  const target = shopRedirectTarget(getRequestURL(event).pathname, bot)
  if (!target) return

  return sendRedirect(event, target, 302)
})

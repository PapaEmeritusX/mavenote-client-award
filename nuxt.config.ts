import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-07-25',
  ssr: false,
  devtools: { enabled: true },

  /**
   * The dev port lives here, NOT only in the `dev` npm script, so that every way
   * of starting the server agrees: `npm run dev`, a bare `npx nuxt dev`, and an
   * IDE run configuration that invokes nuxt directly.
   *
   * 4100 is this project's port. The merchant app uses 4000 and the deployed
   * container maps to 3001 — keep them distinct so two dev servers can coexist.
   *
   * Caveat this port setting cannot fix on its own: Nuxt resolves the port with
   * `get-port-please`, which does NOT fail when 4100 is taken — it picks another
   * port and its fallback is **3000**, not 4101. Verified here. On this machine
   * 3000 belongs to a different Nuxt app, so the failure mode is "your dev server
   * silently shadows another project".
   *
   * `npm run dev` therefore runs `scripts/ensure-port.mjs` first (as `predev`),
   * which refuses to start when 4100 is busy and names the process holding it.
   * If you launch `nuxt dev` directly from an IDE run configuration you bypass
   * that guard — so point the IDE at the npm `dev` script, not at nuxt.
   */
  devServer: {
    port: 4100,
    /**
     * Bind all interfaces, not loopback. This app is developed through a tunnel
     * (dev-client.mavenote.com reverse-proxies to this port), and a loopback-only
     * bind is refused whenever the tunnel client connects over the other IP
     * stack — Nuxt's own default binds `[::1]` (IPv6 only), and `127.0.0.1`
     * binds IPv4 only. Either one silently breaks the tunnel, and the proxy then
     * falls through to whatever else it serves.
     */
    host: '::',
  },

  modules: ['@pinia/nuxt', 'shadcn-nuxt', '@nuxtjs/i18n', 'vue-yandex-maps/nuxt'],

  css: ['~/assets/css/main.css'],

  /**
   * The shop's location, drawn in the app rather than linked out to.
   *
   * `apikey` is deliberately blank here, exactly like `apiBase` below: the
   * module copies this object into `runtimeConfig.public.yandexMaps` and its
   * plugin reads it back with `useRuntimeConfig()` at runtime, so the real key
   * arrives as `NUXT_PUBLIC_YANDEX_MAPS_APIKEY` from the container environment
   * and never gets baked into a build. Hard-coding it here — which is what the
   * merchant app does — would mean a rebuild to rotate it.
   *
   * The key is a browser key and is visible in the page either way; restrict it
   * by HTTP referrer in the Yandex console, not by hiding it.
   *
   * Unset, `<yandex-map>` fails to initialise and ShopMapSheet falls back to
   * the address and the link out, so a missing key costs the map and nothing
   * else.
   */
  yandexMaps: { apikey: '' },

  shadcn: {
    prefix: '',
    componentDir: './app/components/ui',
  },

  i18n: {
    defaultLocale: 'ru',
    strategy: 'no_prefix',
    detectBrowserLanguage: false,
    locales: [
      { code: 'ru', name: 'Русский', file: 'ru.json' },
      { code: 'uz', name: 'Oʻzbekcha', file: 'uz.json' },
      { code: 'en', name: 'English', file: 'en.json' },
    ],
  },

  runtimeConfig: {
    public: {
      apiBase: '',
      clientBot: '',
      appVersion: 'dev',
      debugLogs: false,
    },
  },

  app: {
    // NO `keepalive` here. Copying kapitel's `keepalive: { max: 10 }` was a
    // mistake: Nuxt applies it as the KeepAlive default for EVERY route, so
    // cached pages never re-run `onMounted` and never run `onUnmounted`. That
    // strands the splash on "Signing in…" after a silent 401 re-auth, and leaks
    // the keypad panel and Telegram button handlers across navigations.
    head: {
      htmlAttrs: { class: 'dark', lang: 'ru' },
      meta: [
        {
          name: 'viewport',
          // interactive-widget=resizes-content is deliberately ABSENT — it was
          // tested on device in kapitel and made the layout jump on every field
          // switch. The webview shrinks window.innerHeight with the keyboard
          // regardless, so the flag buys nothing.
          content:
            'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover',
        },
        { name: 'theme-color', content: '#000000' },
        { name: 'screen-orientation', content: 'portrait' },
        { 'http-equiv': 'Cache-Control', content: 'no-cache, no-store, must-revalidate' },
        { 'http-equiv': 'Pragma', content: 'no-cache' },
        { 'http-equiv': 'Expires', content: '0' },
      ],
      script: [{ src: 'https://telegram.org/js/telegram-web-app.js' }],
    },
  },

  vite: {
    plugins: [tailwindcss()],
    server: {
      allowedHosts: ['localhost', '127.0.0.1', '.trycloudflare.com', '.mavenote.com'],
      headers: { 'Cache-Control': 'no-store' },
    },
    /**
     * Every runtime dependency, listed so Vite pre-bundles all of them when the
     * dev server starts.
     *
     * This is not a speed tweak — it prevents a class of phantom bug that is
     * brutal to diagnose. Vite's scanner only finds dependencies reachable from
     * code it can crawl statically, so a dep used by exactly one screen is often
     * discovered the first time someone opens that screen. Vite then re-bundles
     * mid-session, changes `browserHash`, and asks every connected client to
     * full-reload so the two halves of the module graph match again.
     *
     * Desktop obliges. A Telegram Mini App webview frequently does not, and the
     * page carries on with modules from *both* builds. The failures that follow
     * name innocent things and point nowhere near the cause:
     *
     *   TypeError: setup.t is not a function
     *   ReferenceError: Can't find variable: ref
     *   TypeError: Importing a module script failed
     *
     * All three were seen on device, at boot, and none of them is an app bug.
     * `libphonenumber-js` is the worst offender because `usePhoneFormat` is
     * reached only from /verify-phone — which is precisely where a brand-new
     * unverified client lands on their very first launch.
     *
     * So: when you add a runtime dependency, add it here too. The cost of a
     * wrong entry is a slower cold start; the cost of a missing one is an error
     * that reproduces only on a phone.
     */
    optimizeDeps: {
      include: [
        '@telegram-apps/sdk-vue',
        '@vueuse/core',
        'class-variance-authority',
        'clsx',
        'libphonenumber-js',
        'lucide-vue-next',
        'reka-ui',
        'tailwind-merge',
        'v-calendar',
        'vaul-vue',
        // NOT `vue-yandex-maps`. Its own Nuxt module pushes it onto
        // `optimizeDeps.exclude`, and listing it in both is a config that
        // contradicts itself. It is exempt from the rule above for a real
        // reason: it loads the Yandex script from a CDN at runtime rather than
        // being bundled, so there is no pre-bundling for Vite to defer.
      ],
    },
    build: { chunkSizeWarningLimit: 500 },
  },

  routeRules: {
    '/**': { headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' } },
    '/_nuxt/**': { headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
  },
})

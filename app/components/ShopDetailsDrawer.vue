<script setup lang="ts">
import { Drawer, DrawerContent, DrawerTitle } from '~/components/ui/drawer'
import { Button } from '~/components/ui/button'
import { useShopApi } from '~/composables/client/useShopApi'
import { useClientStore } from '~/stores/client'
import { i18nKeyForCode } from '~/types/api/errorCodes'

/**
 * The salon behind an appointment, without leaving the list.
 *
 * The appointments list carries a shop *name* and an id, nothing else — the
 * blurb, the address and the ways to reach it all live on the shop card. So
 * this fetches it, and shows exactly what the shop page shows above its service
 * list, via the same `ShopHeader`.
 *
 * A drawer rather than a navigation because the question it answers ("what is
 * this place, how do I call them?") is a glance. Booking is the way out of that
 * glance, and it is at the bottom where a thumb already is.
 */
const open = defineModel<boolean>({ required: true })
const props = defineProps<{ shopRef: string }>()

const { t } = useI18n()
const { getShop } = useShopApi()
const store = useClientStore()

const loading = ref(false)
const error = ref<string | null>(null)

/**
 * Read from the store rather than held locally: `getShop` caches under the
 * canonical UUID, and a client who opens two appointments at the same salon
 * should see it appear instantly the second time.
 */
const shop = computed(() => store.shops[props.shopRef] ?? null)

/**
 * Fetched when the drawer opens, not when the list renders. An appointments
 * list is a dozen cards at a dozen salons; loading every shop card up front to
 * populate a drawer nobody has asked for would be a dozen requests for nothing.
 *
 * `immediate`, and that is not optional here.
 *
 * The page mounts this component and opens it in the same tick — `v-if` on the
 * shop ref, `v-model` already true — so by the time setup runs, `open` is
 * true and has never *changed*. A plain watcher sees nothing, no request is
 * ever made, and the drawer sits on "loading" for as long as anyone is willing
 * to look at it. Closing and reopening then works, because that finally
 * produces the false → true edge the watcher was waiting for, which is exactly
 * how the bug presented: unbearably slow the first time, instant the second.
 */
watch(
  open,
  async (isOpen) => {
    if (!isOpen || shop.value || loading.value) return

    loading.value = true
    error.value = null
    const result = await getShop(props.shopRef)
    loading.value = false

    if (!result.success) error.value = i18nKeyForCode(result.error.code)
  },
  { immediate: true },
)

/* ------------------------------------------------------ booking, by morphing */

/**
 * Book here — with the salon's block carrying across into the page.
 *
 * An earlier version grew the panel's `height` to fill the screen and then
 * navigated. It looked rigid for two reasons, and both are worth recording. The
 * growth relaid the text out on every frame, so the name, the blurb and the
 * chips each shifted independently instead of travelling together; and it was
 * sequential — animate, *then* swap — so the swap was a cut at the end of a
 * movement rather than part of it.
 *
 * A view transition does the whole thing at once. The browser snapshots the
 * screen as it is, lets the route change, snapshots it again, and crossfades
 * between the two. `ShopHeader` carries a `view-transition-name`, and it is the
 * same block on both sides — drawer and page — so that one element is matched
 * across the pair and animated from where it was to where it lands, while
 * everything else fades. Nothing is measured, nothing reflows mid-flight.
 *
 * Scoped to this one call rather than switched on for the whole app: it is the
 * one navigation with something to carry across, and `experimental.viewTransition`
 * would apply to every route change in the app.
 *
 * Unsupported — anything before Chrome 111 or Safari 18 — falls through to a
 * plain navigation, as does a request for reduced motion.
 */
async function bookHere() {
  const target = `/shop/${props.shopRef}`
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const startViewTransition = document.startViewTransition?.bind(document)

  if (!startViewTransition || reducedMotion) {
    await navigateTo(target)
    return
  }

  startViewTransition(async () => {
    await navigateTo(target)
    // Two ticks: the first flushes the route change, the second the page that
    // renders from it. Snapshotting between them catches a half-built screen.
    await nextTick()
    await nextTick()
  })
}
</script>

<template>
  <Drawer v-model:open="open">
    <!--
      Rounder than the shadcn default's `rounded-t-[10px]`, which reads as a
      panel that happens to be at the bottom rather than as a sheet pulled up
      over the list. Set here rather than in `ui/drawer` so the vendored
      component stays as generated; `cn()` merges it over the base radius.
    -->
    <DrawerContent class="overflow-hidden rounded-t-3xl border-border bg-surface">
      <!--
        Outside the scrolling region on purpose: it is the drawer's paper, so it
        stays put while the contents move over it. `overflow-hidden` above keeps
        its square block from poking out past the rounded corners.
      -->
      <ShopWatermark v-if="shop" :text="shop.shopName" />

      <!--
        `min-h` as well as `max-h`: sized to its contents alone, a salon with a
        one-line blurb and two chips opened as a strip along the bottom of the
        screen. A drawer that comes up to meet the thumb reads as a place you
        have arrived at; one that peeks over the edge reads as a toast.
      -->
      <div class="relative mx-auto flex max-h-[88dvh] min-h-[58dvh] w-full max-w-md flex-col">
        <div class="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
          <!--
            The accessible name, and only that — always hidden, never doing
            double duty as the visible state below.

            It used to render the loading text when the card had not arrived,
            which meant a failed fetch showed "Loading…" as a heading above its
            own error message. A title has to exist from the first frame, so it
            cannot wait for the name; it falls back to what this drawer is
            rather than to what it is currently doing.
          -->
          <DrawerTitle class="sr-only">
            {{ shop?.shopName ?? t('appointments.shopDetails') }}
          </DrawerTitle>

          <ShopHeader v-if="shop" :shop="shop" as="div" title-class="text-lg font-medium text-fg" />

          <p v-else-if="error" class="py-8 text-center text-sm text-danger">{{ t(error) }}</p>
          <p v-else class="py-8 text-center text-sm text-fg-subtle">{{ t('common.loading') }}</p>
        </div>

        <!--
          Outside the scroll region, so it is reachable without scrolling to the
          end of a long description. Only once the card is here: a booking button
          for a salon that failed to load has nothing to book.
        -->
        <div v-if="shop" class="px-4 pb-6 pt-3">
          <Button class="w-full" @click="bookHere">{{ t('appointments.newBooking') }}</Button>
        </div>
      </div>
    </DrawerContent>
  </Drawer>
</template>

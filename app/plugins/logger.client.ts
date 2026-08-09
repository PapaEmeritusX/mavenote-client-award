import { setDebugLogging } from '~/lib/logger'

export default defineNuxtPlugin(() => {
  const config = useRuntimeConfig()
  setDebugLogging(import.meta.dev || config.public.debugLogs === true)
})

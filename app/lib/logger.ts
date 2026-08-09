/**
 * Scoped logging. `debug` is suppressed unless explicitly enabled, so
 * production builds do not narrate auth and API traffic to the console.
 * Warnings and errors always surface.
 *
 * The flag is a module-level variable rather than a runtime-config read so
 * this module stays pure and testable outside a Nuxt context.
 * `plugins/logger.client.ts` wires it up at boot.
 */
let debugEnabled = false

export function setDebugLogging(enabled: boolean): void {
  debugEnabled = enabled
}

export interface Logger {
  debug(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
}

export function createLogger(scope: string): Logger {
  const tag = `[${scope}]`
  return {
    debug(...args) {
      if (debugEnabled) console.debug(tag, ...args)
    },
    warn(...args) {
      console.warn(tag, ...args)
    },
    error(...args) {
      console.error(tag, ...args)
    },
  }
}

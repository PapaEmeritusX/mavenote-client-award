import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createLogger, setDebugLogging } from '~/lib/logger'

describe('createLogger', () => {
  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    setDebugLogging(false)
  })

  it('suppresses debug output when logging is disabled', () => {
    setDebugLogging(false)
    createLogger('Auth').debug('token', 'abc')
    expect(console.debug).not.toHaveBeenCalled()
  })

  it('emits scoped debug output when logging is enabled', () => {
    setDebugLogging(true)
    createLogger('Auth').debug('hello')
    expect(console.debug).toHaveBeenCalledWith('[Auth]', 'hello')
  })

  it('always emits warnings and errors regardless of the flag', () => {
    setDebugLogging(false)
    const log = createLogger('Api')
    log.warn('careful')
    log.error('boom')
    expect(console.warn).toHaveBeenCalledWith('[Api]', 'careful')
    expect(console.error).toHaveBeenCalledWith('[Api]', 'boom')
  })
})

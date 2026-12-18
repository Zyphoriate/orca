import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLocalExecutionHostLabel } from './execution-host'
import { WEB_CLIENT_LOCAL_HOST_LABEL } from './web-client-host-label'

const windowsUserAgent =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function asBrowser(pathname: string, webClient: boolean): void {
  vi.stubGlobal('navigator', { userAgent: windowsUserAgent })
  vi.stubGlobal('window', {
    ...(webClient ? { __ORCA_WEB_CLIENT__: true } : {}),
    location: { pathname }
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('getLocalExecutionHostLabel', () => {
  it('names the machine it runs on where that machine is the viewer machine', () => {
    asBrowser('/', false)
    expect(getLocalExecutionHostLabel()).toBe('Local Windows')
    expect(getLocalExecutionHostLabel('linux')).toBe('Local Linux')
  })

  it('names the server, never the viewer machine, in the web client', () => {
    asBrowser('/web-index.html', true)
    expect(getLocalExecutionHostLabel()).toBe(WEB_CLIENT_LOCAL_HOST_LABEL)
    // An explicit platform is the scanned host's own and still cannot become a local row label.
    expect(getLocalExecutionHostLabel('win32')).toBe(WEB_CLIENT_LOCAL_HOST_LABEL)
  })

  it('detects the web client by the served path when no flag was installed', () => {
    vi.stubGlobal('navigator', { userAgent: windowsUserAgent })
    vi.stubGlobal('window', { location: { pathname: '/p/web-index.html' } })
    expect(getLocalExecutionHostLabel()).toBe(WEB_CLIENT_LOCAL_HOST_LABEL)
  })
})

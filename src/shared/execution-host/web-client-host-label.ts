// A served browser tab owns no computer: its `local` routes to the single server it paired to.

/** The `local` host's label in the web client, which is the server rather than the viewer's machine. */
export const WEB_CLIENT_LOCAL_HOST_LABEL = 'Orca server'

// Read through Reflect: main and orcad declare no `window` binding, so a bare reference would throw.
function readFromWindow(key: string): unknown {
  const win: unknown = Reflect.get(globalThis, 'window')
  return typeof win === 'object' && win !== null ? Reflect.get(win, key) : undefined
}

/** True only in the served web client; Electron main, orcad and the desktop renderer read false. */
export function isWebClientRuntime(): boolean {
  if (readFromWindow('__ORCA_WEB_CLIENT__') === true) {
    return true
  }
  const location = readFromWindow('location')
  const pathname: unknown =
    typeof location === 'object' && location !== null
      ? Reflect.get(location, 'pathname')
      : undefined
  return typeof pathname === 'string' && pathname.endsWith('/web-index.html')
}

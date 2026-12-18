// WebUI network exposure: which interface browsers reach, and which address an offer advertises.
import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import {
  isLoopbackBindHost,
  ORCAD_LOOPBACK_BIND_HOST,
  resolveOrcadBindHost
} from '../../shared/remote-runtime/orcad-lifecycle/orcad-bind-address'
import { isPairingWildcardHostname } from '../../shared/network/pairing-url'
import { WEB_CLIENT_INDEX_FILENAME } from '../../shared/web-client/bundled-web-client-root'
import { DEFAULT_WS_PORT } from '../runtime/rpc/server/runtime-rpc-pairing-types'

export const WEBUI_BIND_ENV = 'ORCA_WEBUI_BIND'
export const WEBUI_PUBLIC_URL_ENV = 'ORCA_WEBUI_PUBLIC_URL'

export type WebuiExposure = {
  /** Literal IP the WebUI listener answers on; null keeps the host's own default. */
  bind: string | null
  /** Absolute http(s) base browsers open (a LAN address or a reverse proxy); null advertises the bound address. */
  publicUrl: string | null
}

export const LOOPBACK_WEBUI_EXPOSURE: WebuiExposure = { bind: null, publicUrl: null }

export class WebuiExposureError extends Error {
  readonly code = 'webui_invalid_exposure'

  constructor(message: string) {
    super(message)
    this.name = 'WebuiExposureError'
  }
}

const WEBUI_BIND_ALIASES = new Map<string, string>([
  ['local', ORCAD_LOOPBACK_BIND_HOST],
  ['localhost', ORCAD_LOOPBACK_BIND_HOST],
  ['loopback', ORCAD_LOOPBACK_BIND_HOST],
  ['lan', '0.0.0.0'],
  ['all', '0.0.0.0'],
  ['any', '0.0.0.0'],
  ['public', '0.0.0.0']
])

/** Literal IP or a documented alias; hostnames stay refused because DNS decides the interface. */
export function normalizeWebuiBind(raw: string): string {
  const value = raw.trim()
  if (value.length === 0) {
    throw new WebuiExposureError('Expected an address such as 0.0.0.0, 192.168.1.20 or lan.')
  }
  const alias = WEBUI_BIND_ALIASES.get(value.toLowerCase())
  if (alias) {
    return alias
  }
  try {
    return resolveOrcadBindHost(value)
  } catch (error) {
    throw new WebuiExposureError(
      error instanceof Error ? error.message : `Invalid bind address: ${raw}`
    )
  }
}

/** Origin plus optional path prefix, no trailing slash: what a browser types before /web-index.html. */
export function normalizeWebuiPublicUrl(raw: string): string {
  const value = raw.trim()
  if (value.length === 0) {
    throw new WebuiExposureError(
      'Expected a URL such as http://192.168.1.20:6768 or https://orca.example.com.'
    )
  }
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    throw new WebuiExposureError(`Public URL is not a valid URL (got '${raw}').`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebuiExposureError(
      `Public URL must be http(s) (got '${url.protocol.replace(':', '')}').`
    )
  }
  if (url.username || url.password) {
    throw new WebuiExposureError('Public URL must not carry credentials.')
  }
  if (url.search || url.hash) {
    throw new WebuiExposureError(
      'Public URL must not carry a query or fragment; the access key is appended to it.'
    )
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  if (hostname.length === 0 || isPairingWildcardHostname(hostname)) {
    throw new WebuiExposureError('Public URL must name one host, not a wildcard address.')
  }
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`
}

export function webuiPublicUrlHost(publicUrl: string | null): string | null {
  if (!publicUrl) {
    return null
  }
  try {
    return new URL(publicUrl).hostname.replace(/^\[|\]$/g, '')
  } catch {
    return null
  }
}

/** True when the WebUI is meant to be reachable from another machine. */
export function webuiExposureIsNetworkExposed(exposure: WebuiExposure): boolean {
  if (exposure.bind && !isLoopbackBindHost(exposure.bind)) {
    return true
  }
  const host = webuiPublicUrlHost(exposure.publicUrl)
  return host !== null && host !== 'localhost' && !isLoopbackBindHost(host)
}

/** Interface the runtime listener must answer on; null leaves the loopback-only default untouched. */
export function webuiListenerBindHost(exposure: WebuiExposure): string | null {
  const bind = exposure.bind
  if (!bind || isLoopbackBindHost(bind)) {
    return null
  }
  return bind
}

/** A pinned public URL beats the request Host header, which any client can forge. */
export function webuiOfferAddress(
  exposure: WebuiExposure,
  requestHost: string | null | undefined
): string | null {
  if (exposure.publicUrl) {
    return exposure.publicUrl
  }
  return normalizeWebuiRequestHost(requestHost)
}

/** A `Host` header is a usable address only when it names one host with no path, user or wildcard. */
export function normalizeWebuiRequestHost(raw: string | null | undefined): string | null {
  const value = raw?.trim()
  if (!value || value.length > 253 || /[\s/\\?#@\\]/.test(value)) {
    return null
  }
  let url: URL
  try {
    url = new URL(`http://${value}`)
  } catch {
    return null
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  if (hostname.length === 0 || isPairingWildcardHostname(hostname) || url.pathname !== '/') {
    return null
  }
  return url.host
}

export type WebuiEntryUrlInput = {
  exposure: WebuiExposure
  accessKey: string | undefined
  /** Endpoint of a running listener, preferred when it parses. */
  endpoint?: string | null
  /** Host the browser dials when no public URL or live endpoint exists. */
  host?: string | null
  port?: number | null
}

/** Browser entry URL, or null when there is no access key to build one from. */
export function webuiEntryUrl(input: WebuiEntryUrlInput): string | null {
  const { exposure, accessKey } = input
  if (!accessKey) {
    return null
  }
  const base =
    exposure.publicUrl ??
    webuiHttpBaseFromEndpoint(input.endpoint) ??
    webuiHttpBaseFromHostPort(input.host ?? exposure.bind, input.port)
  if (!base) {
    return null
  }
  return `${base}/${WEB_CLIENT_INDEX_FILENAME}?k=${encodeURIComponent(accessKey)}`
}

/** ws(s):// bound endpoint to the http(s) origin a browser opens; a wildcard bind reads as loopback. */
export function webuiHttpBaseFromEndpoint(endpoint: string | null | undefined): string | null {
  if (!endpoint) {
    return null
  }
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:' && url.protocol !== 'http:') {
      return null
    }
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
    if (isPairingWildcardHostname(url.hostname.replace(/^\[|\]$/g, ''))) {
      url.hostname = ORCAD_LOOPBACK_BIND_HOST
    }
    url.pathname = ''
    url.search = ''
    url.hash = ''
    return url.toString().replace(/\/$/, '')
  } catch {
    return null
  }
}

function webuiHttpBaseFromHostPort(
  host: string | null | undefined,
  port: number | null | undefined
): string | null {
  const value = host?.trim()
  const hostname = !value || isPairingWildcardHostname(value) ? ORCAD_LOOPBACK_BIND_HOST : value
  const bracketed = isIP(hostname) === 6 ? `[${hostname}]` : hostname
  return `http://${bracketed}:${port ?? DEFAULT_WS_PORT}`
}

const LAN_SITE_PATTERN =
  /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd][0-9a-f]{2}:)/i
const PHYSICAL_INTERFACE = /^(?:eth\d*|en\d*|wlan\d*|wi-?fi\d*|lan\d*|em\d+|bond\d*|igb\d*)$/i
const VIRTUAL_INTERFACE =
  /^(?:docker\d*|br[-/].*|veth.*|virbr\d*|vmnet\d*|vboxnet\d*|lxc.*|awdl\d*|llw\d*|anpi\d*|lo)$/i

/** A site-private LAN adapter beats a bridge, a tunnel, and anything unclassified. */
function webuiHostRank(host: string, name: string): number {
  if (VIRTUAL_INTERFACE.test(name)) {
    return 3
  }
  if (PHYSICAL_INTERFACE.test(name)) {
    return 0
  }
  return LAN_SITE_PATTERN.test(host) ? 1 : 2
}

/** Addresses a LAN browser can dial on this machine, loopback excluded; physical LANs first. */
export function webuiNetworkHosts(
  interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()
): string[] {
  const found: { host: string; rank: number }[] = []
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const address of addresses ?? []) {
      if (address.internal || !address.address) {
        continue
      }
      const bare = address.address.split('%')[0]!
      if (isIP(bare) === 0 || isLoopbackBindHost(bare)) {
        continue
      }
      const host = isIP(bare) === 6 ? `[${bare}]` : bare
      if (!found.some((entry) => entry.host === host)) {
        found.push({ host, rank: webuiHostRank(host, name) })
      }
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map((entry) => entry.host)
}

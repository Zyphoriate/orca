import { PAIRING_INPUT_MAX_CHARACTERS } from '../../../../shared/remote-runtime/pairing/mobile-pairing-protocol-limits'
import { normalizeWebSocketEndpoint, type WebPairingOffer } from './web-pairing'

const WEBUI_OFFER_PATH = '/webui/session'
const WEBUI_KEY_QUERY_PARAM = 'k'

export function readWebuiAccessKeyFromLocation(location: Pick<Location, 'search'>): string | null {
  const value = new URLSearchParams(location.search).get(WEBUI_KEY_QUERY_PARAM)
  return value && /^[0-9a-f]{16,128}$/.test(value.trim()) ? value.trim() : null
}

/**
 * Same-origin WebUI bootstrap: the runtime server mints a runtime-scope offer for the
 * access key, so a browser on `<server>/web-index.html?k=…` connects without pairing input.
 */
export async function fetchSameOriginWebPairingOffer(
  accessKey: string,
  signal?: AbortSignal
): Promise<WebPairingOffer | null> {
  const offerUrl = new URL(WEBUI_OFFER_PATH, window.location.origin)
  offerUrl.searchParams.set(WEBUI_KEY_QUERY_PARAM, accessKey)
  let payload: unknown
  try {
    const response = await fetch(offerUrl, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      ...(signal ? { signal } : {})
    })
    if (!response.ok) {
      return null
    }
    payload = await response.json()
  } catch {
    return null
  }
  if (!isRecord(payload) || typeof payload.pairingUrl !== 'string') {
    return null
  }
  const offer = parseWebuiOfferPayload(payload.pairingUrl)
  // A cross-origin endpoint would leak the key minted for this origin's browser.
  return offer && offerEndpointIsSameOrigin(offer) ? offer : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseWebuiOfferPayload(pairingUrl: string): WebPairingOffer | null {
  if (pairingUrl.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return null
  }
  const code = pairingUrl.startsWith('orca://')
    ? new URL(pairingUrl).searchParams.get('code')
    : pairingUrl
  if (!code) {
    return null
  }
  let json: unknown
  try {
    json = JSON.parse(new TextDecoder().decode(base64UrlToBytes(code)))
  } catch {
    return null
  }
  if (!isRecord(json)) {
    return null
  }
  if (
    json.v !== 2 ||
    typeof json.endpoint !== 'string' ||
    typeof json.deviceToken !== 'string' ||
    typeof json.publicKeyB64 !== 'string'
  ) {
    return null
  }
  return {
    v: 2,
    endpoint: normalizeWebSocketEndpoint(json.endpoint),
    deviceToken: json.deviceToken,
    publicKeyB64: json.publicKeyB64,
    pairedDeviceId: typeof json.pairedDeviceId === 'string' ? json.pairedDeviceId : undefined,
    scope: 'runtime'
  }
}

/** ws(s):// and http(s):// name the same server; a LAN browser dials the host it loaded the page from. */
export function offerEndpointIsSameOrigin(
  offer: WebPairingOffer,
  pageOrigin: string = window.location.origin
): boolean {
  const page = httpOriginOf(pageOrigin)
  const endpoint = httpOriginOf(offer.endpoint)
  return endpoint !== null && endpoint === page
}

function httpOriginOf(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.protocol === 'ws:') {
      url.protocol = 'http:'
    } else if (url.protocol === 'wss:') {
      url.protocol = 'https:'
    } else if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null
    }
    return url.origin.toLowerCase()
  } catch {
    return null
  }
}

function base64UrlToBytes(value: string): Uint8Array {
  const binary = globalThis.atob(
    value
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(value.length / 4) * 4, '=')
  )
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

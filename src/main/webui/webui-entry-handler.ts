import { timingSafeEqual } from 'node:crypto'
import {
  answerWithoutWebClient,
  createStaticWebClientHandler
} from '../runtime/rpc/transports/websocket/static-web-client-handler'
import {
  classifyNetworkSource,
  normalizeSourceAddress
} from '../runtime/rpc/transports/websocket/source-admission/network-source-class'
import type {
  WebuiOfferContext,
  WebuiTransportOption
} from '../runtime/rpc/server/webui-transport-options'
import type { RequestListener, IncomingMessage, ServerResponse } from 'node:http'

/** Serve static web client assets with the WebUI offer route composed in front when enabled. */
export function createWebuiAwareHttpListener(options: {
  staticRoot?: string
  webui?: WebuiTransportOption
}): RequestListener {
  const staticHandler = options.staticRoot
    ? createStaticWebClientHandler(options.staticRoot)
    : answerWithoutWebClient
  return options.webui
    ? createWebuiEntryHandler({
        staticHandler,
        createOffer: options.webui.offer,
        keyMatches: (accessKey) => options.webui!.keyMatches(accessKey)
      })
    : staticHandler
}

const WEBUI_RESPONSE_HEADERS = {
  'cache-control': 'no-store',
  'content-type': 'application/json; charset=utf-8',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff'
} as const

const WEBUI_OFFER_PATH = '/webui/session'
const WEBUI_KEY_QUERY_PARAM = 'k'

export type WebuiEntryHandlerOptions = {
  /** Non-WebUI requests fall through to the bundled web client. */
  staticHandler: RequestListener
  /** Mint a fresh runtime-scope pairing offer for a validated access key. */
  createOffer: (
    accessKey: string,
    context: WebuiOfferContext
  ) => Promise<{ available: true; pairingUrl: string } | { available: false; guidance: string }>
  /** Persisted-key comparison; the handler normalizes shape before calling. */
  keyMatches: (accessKey: string) => Promise<boolean>
}

export function createWebuiEntryHandler(options: WebuiEntryHandlerOptions): RequestListener {
  return (request, response) => {
    if (!isWebuiOfferRequest(request.url)) {
      options.staticHandler(request, response)
      return
    }
    void handleWebuiOfferRequest(request, response, options)
  }
}

/** Only the two socket facts and the dialled host are read, so callers and tests need no cast. */
export type WebuiOfferRequestSource = {
  socket: { remoteAddress?: string; localAddress?: string }
  headers: { host?: string }
}

/** The address and reach an offer should carry, read from the socket the browser used. */
export function webuiOfferContext(request: WebuiOfferRequestSource): WebuiOfferContext {
  const { localAddress, remoteAddress } = request.socket
  const sourceClass = classifyNetworkSource(remoteAddress)
  return {
    requestHost: request.headers.host ?? null,
    offComputer:
      sourceClass !== null &&
      sourceClass !== 'loopback' &&
      normalizeSourceAddress(remoteAddress) !== normalizeSourceAddress(localAddress)
  }
}

function isWebuiOfferRequest(rawUrl: string | undefined): boolean {
  if (!rawUrl) {
    return false
  }
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(rawUrl, 'http://127.0.0.1').pathname)
  } catch {
    return false
  }
  return pathname === WEBUI_OFFER_PATH || pathname === `${WEBUI_OFFER_PATH}/`
}

async function handleWebuiOfferRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: WebuiEntryHandlerOptions
): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD')
    writeWebuiJson(response, 405, { error: 'method_not_allowed' })
    return
  }
  const presentedKey = readWebuiAccessKey(request.url)
  if (!presentedKey || !(await safeKeyEquals(presentedKey, options.keyMatches))) {
    writeWebuiJson(response, 401, { error: 'invalid_key' })
    return
  }
  const offer = await options.createOffer(presentedKey, webuiOfferContext(request))
  if (!offer.available) {
    writeWebuiJson(response, 503, { error: 'offer_unavailable', guidance: offer.guidance })
    return
  }
  writeWebuiJson(response, 200, { pairingUrl: offer.pairingUrl })
}

// Normalize then pad the length so response timing cannot leak the key length.
async function safeKeyEquals(
  presented: string,
  matches: (accessKey: string) => Promise<boolean>
): Promise<boolean> {
  const normalized = presented.trim()
  if (!/^[0-9a-f]{16,128}$/.test(normalized)) {
    return false
  }
  const probe = 'x'.repeat(normalized.length)
  timingSafeEqual(Buffer.from(probe), Buffer.from(normalized))
  return await matches(normalized)
}

function readWebuiAccessKey(rawUrl: string | undefined): string | null {
  if (!rawUrl) {
    return null
  }
  try {
    return new URL(rawUrl, 'http://127.0.0.1').searchParams.get(WEBUI_KEY_QUERY_PARAM)
  } catch {
    return null
  }
}

function writeWebuiJson(
  response: ServerResponse,
  status: number,
  body: Record<string, unknown>
): void {
  if (response.destroyed) {
    return
  }
  for (const [header, value] of Object.entries(WEBUI_RESPONSE_HEADERS)) {
    response.setHeader(header, value)
  }
  response.statusCode = status
  response.end(JSON.stringify(body))
}

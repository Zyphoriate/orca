import {
  readWebuiAccessKeySnapshot,
  webuiPresentedKeyMatches
} from '../../../../shared/webui/webui-settings-store'
import {
  LOOPBACK_WEBUI_EXPOSURE,
  webuiOfferAddress,
  type WebuiExposure
} from '../../../../shared/webui/webui-exposure'
import type { RuntimePairingReach } from '../../../../shared/remote-runtime/pairing/runtime-pairing-reach'
import type { WebuiOfferRequest, WebuiOfferResult } from './runtime-rpc-pairing-types'

/** What the HTTP request that minted an offer says about the browser behind it. */
export type WebuiOfferContext = {
  /** Host[:port] the browser dialed, read from its `Host` header. */
  requestHost: string | null
  /** The peer address is off this machine, so the device must be allowed to return from the network. */
  offComputer: boolean
}

export type WebuiOfferMinter = (
  accessKey: string,
  context: WebuiOfferContext
) => Promise<{ available: true; pairingUrl: string } | { available: false; guidance: string }>

export type WebuiTransportOption = {
  offer: WebuiOfferMinter
  keyMatches: (accessKey: string) => Promise<boolean>
}

/**
 * Compare the presented key without a synchronous read on the request path. The cached key is
 * dropped whenever the file's identity changes, and writes publish by rename, so `orca webui
 * rotate` and `orca webui off` take effect on the next request rather than at the next restart.
 */
export function webuiKeyValidator(userDataPath: string): (accessKey: string) => Promise<boolean> {
  let cached: { stamp: string; key: string | null } = { stamp: '', key: null }
  return async (accessKey) => {
    const snapshot = await readWebuiAccessKeySnapshot(userDataPath)
    if (snapshot.stamp !== cached.stamp) {
      cached = { stamp: snapshot.stamp, key: snapshot.key }
    }
    return webuiPresentedKeyMatches(cached.key ?? undefined, accessKey)
  }
}

/** Hosts that can mint a WebUI offer; RuntimeRpcPairing supplies one through its context getter. */
export type WebuiOfferHost = {
  userDataPath: string
  enableWebui: boolean
  webuiExposure?: WebuiExposure | null
  createWebuiOffer?: (args: WebuiOfferRequest) => Promise<WebuiOfferResult>
}

type PairingOfferOutcome =
  | { available: true; pairingUrl: string; endpoint: string; deviceId: string }
  | { available: false; guidance: string }

type PairingOfferCreator = (args: {
  address?: string | null
  name?: string
  scope?: 'runtime' | 'mobile'
  reach?: RuntimePairingReach
}) => PairingOfferOutcome

/** Shared mint: validate the access key, then createPairingOffer through the caller's creator. */
export async function createWebuiOfferForHost(
  keyMatches: (accessKey: string) => Promise<boolean>,
  request: WebuiOfferRequest,
  createPairingOffer: PairingOfferCreator
): Promise<WebuiOfferResult> {
  if (!(await keyMatches(request.accessKey))) {
    return { available: false, reason: 'unauthorized', guidance: 'Invalid WebUI access key.' }
  }
  const offer = createPairingOffer({
    name: 'WebUI Browser',
    scope: 'runtime',
    // A browser that reached this listener over the network returns over it; a port-forwarded one stays local.
    reach: request.offComputer ? 'network' : 'this-computer',
    address: request.address
  })
  if (!offer.available) {
    return { available: false, reason: 'unavailable', guidance: offer.guidance }
  }
  return {
    available: true,
    pairingUrl: offer.pairingUrl,
    endpoint: offer.endpoint,
    deviceId: offer.deviceId
  }
}

/** WebUI access mints offers through the pairing class; absent until enabled via `orca webui`. */
export function webuiTransportOptions(host: WebuiOfferHost): { webui?: WebuiTransportOption } {
  if (host.enableWebui !== true || !host.createWebuiOffer) {
    return {}
  }
  const createWebuiOffer = host.createWebuiOffer
  const exposure = host.webuiExposure ?? LOOPBACK_WEBUI_EXPOSURE
  const offer: WebuiOfferMinter = async (accessKey, context) =>
    createWebuiOffer({
      accessKey,
      offComputer: context.offComputer,
      // The configured public address wins: a forged Host header must not steer where offers point.
      address: webuiOfferAddress(exposure, context.requestHost)
    })
  return {
    webui: { offer, keyMatches: webuiKeyValidator(host.userDataPath) }
  }
}

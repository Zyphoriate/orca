import { webuiAccessKeyMatches } from '../../../webui/webui-settings-store'
import {
  LOOPBACK_WEBUI_EXPOSURE,
  webuiOfferAddress,
  type WebuiExposure
} from '../../../webui/webui-exposure'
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
) => { available: true; pairingUrl: string } | { available: false; guidance: string }

export type WebuiTransportOption = {
  offer: WebuiOfferMinter
  keyMatches: (accessKey: string) => boolean
}

export function webuiKeyValidator(userDataPath: string): (accessKey: string) => boolean {
  return (accessKey) => webuiAccessKeyMatches(userDataPath, accessKey)
}

/** Hosts that can mint a WebUI offer; RuntimeRpcPairing supplies one through its context getter. */
export type WebuiOfferHost = {
  userDataPath: string
  enableWebui: boolean
  webuiExposure?: WebuiExposure | null
  createWebuiOffer?: (args: WebuiOfferRequest) => WebuiOfferResult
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
export function createWebuiOfferForHost(
  keyMatches: (accessKey: string) => boolean,
  request: WebuiOfferRequest,
  createPairingOffer: PairingOfferCreator
): WebuiOfferResult {
  if (!keyMatches(request.accessKey)) {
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
  const offer: WebuiOfferMinter = (accessKey, context) =>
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

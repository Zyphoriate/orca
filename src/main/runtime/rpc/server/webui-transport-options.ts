import { webuiAccessKeyMatches, webuiSettingsPath } from '../../../webui/webui-settings-store'
import type { WebuiOfferResult } from './runtime-rpc-pairing-types'

export type WebuiOfferMinter = (
  accessKey: string
) => { available: true; pairingUrl: string } | { available: false; guidance: string }

export type WebuiTransportOption = {
  offer: WebuiOfferMinter
  keyMatches: (accessKey: string) => boolean
}

export function webuiKeyValidator(userDataPath: string): (accessKey: string) => boolean {
  return (accessKey) => webuiAccessKeyMatches(webuiSettingsPath(userDataPath), accessKey)
}

/** Hosts that can mint a WebUI offer; RuntimeRpcPairing supplies one through its context getter. */
export type WebuiOfferHost = {
  userDataPath: string
  enableWebui: boolean
  createWebuiOffer?: (args: { accessKey: string; address?: string | null }) => WebuiOfferResult
}

type PairingOfferOutcome =
  | { available: true; pairingUrl: string; endpoint: string; deviceId: string }
  | { available: false; guidance: string }

type PairingOfferCreator = (args: {
  address?: string | null
  name?: string
  scope?: 'runtime' | 'mobile'
  reach?: 'network' | 'this-computer'
}) => PairingOfferOutcome

/** Shared mint: validate the access key, then createPairingOffer through the caller's creator. */
export function createWebuiOfferForHost(
  keyMatches: (accessKey: string) => boolean,
  accessKey: string,
  createPairingOffer: PairingOfferCreator
): WebuiOfferResult {
  if (!keyMatches(accessKey)) {
    return { available: false, reason: 'unauthorized', guidance: 'Invalid WebUI access key.' }
  }
  const offer = createPairingOffer({
    name: 'WebUI Browser',
    scope: 'runtime',
    reach: 'this-computer'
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
  const offer: WebuiOfferMinter = (accessKey) => createWebuiOffer({ accessKey })
  return {
    webui: { offer, keyMatches: webuiKeyValidator(host.userDataPath) }
  }
}

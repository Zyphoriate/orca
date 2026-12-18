import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { resolveAdvertisedPairingEndpoint } from '../runtime/rpc/server/pairing/network/pairing-endpoint'
import { getDefaultPairingAddress } from '../runtime/rpc/server/pairing/network/pairing-network-interfaces'
import { assertServeProjectRoot, renderServePairingQr } from './serve-pairing-output'
import { isWebuiEnabled, readWebuiSettings } from '../webui/webui-settings-store'
import type { ServeReadiness, ServeReadinessOutput } from './serve-readiness'

export async function buildServePairingReadiness(
  options: {
    pairingAddress?: string | null
    noPairing?: boolean
    mobilePairing?: boolean
    grantDesktopControl?: boolean
    userDataPath?: string
  },
  rpc: Pick<OrcaRuntimeRpcServer, 'getWebSocketEndpoint' | 'createPairingOffer'>
): Promise<Pick<ServeReadiness, 'boundEndpoint' | 'advertisedEndpoint' | 'pairing' | 'webuiUrl'>> {
  const boundEndpoint = rpc.getWebSocketEndpoint()
  // A phone can't dial the loopback a wildcard bind advertises; pick the address `orca pair --mobile` would.
  const pairingAddress =
    options.pairingAddress ||
    (options.mobilePairing && boundEndpoint
      ? // Interface discovery can throw (ERR_SYSTEM_ERROR); readiness must still publish.
        await getDefaultPairingAddress(new URL(boundEndpoint).hostname).catch(() => null)
      : null)
  const advertised = boundEndpoint
    ? resolveAdvertisedPairingEndpoint(boundEndpoint, pairingAddress)
    : null
  const offer = options.noPairing
    ? ({
        available: false,
        reason: 'disabled_by_operator',
        guidance: 'Restart without --no-pairing to create a client pairing offer.'
      } as const)
    : rpc.createPairingOffer({
        address: pairingAddress,
        name: `${options.mobilePairing ? 'Mobile' : 'CLI'} ${new Date().toLocaleDateString()}`,
        scope: options.mobilePairing ? 'mobile' : 'runtime',
        grants: options.grantDesktopControl ? ['desktop-control'] : []
      })

  return {
    boundEndpoint,
    advertisedEndpoint: advertised?.ok ? advertised.endpoint : null,
    pairing: offer.available
      ? {
          available: true,
          url: offer.pairingUrl,
          endpoint: offer.endpoint,
          deviceId: offer.deviceId,
          webClientUrl: offer.webClientUrl,
          scope: options.mobilePairing ? 'mobile' : 'runtime',
          qr: options.mobilePairing ? await renderServePairingQr(offer.pairingUrl) : null
        }
      : offer,
    ...(options.userDataPath && isWebuiEnabled(options.userDataPath) && advertised?.ok
      ? {
          webuiUrl: webuiEntryUrl(
            advertised.endpoint,
            readWebuiSettings(options.userDataPath).accessKey
          )
        }
      : {})
  }
}

function webuiEntryUrl(endpoint: string, accessKey: string | undefined): string | undefined {
  if (!accessKey) {
    return undefined
  }
  const url = new URL(endpoint)
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
  url.pathname = '/web-index.html'
  url.search = `?k=${encodeURIComponent(accessKey)}`
  return url.toString()
}

export function servePublishMode(options: {
  recipeJson?: boolean
  projectRoot?: string | null
  json?: boolean
}): ServeReadinessOutput {
  return options.recipeJson && options.projectRoot
    ? { mode: 'recipe-json', projectRoot: assertServeProjectRoot(options.projectRoot) }
    : { mode: options.json ? 'json' : 'human' }
}

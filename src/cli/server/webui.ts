import type { CommandHandler } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { getOptionalPositiveIntegerFlag, getPresentNonBlankStringFlag } from '../arguments/flags'
import { isProcessRunning } from '../runtime/connection/runtime-pid-liveness'
import { tryReadMetadata } from '../runtime/profile/metadata'
import { resolveLaunchUserDataPath } from '../runtime/profile/launch-user-data-path'
import { findTransport } from '../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import {
  disableWebui,
  ensureWebuiAccessKey,
  isWebuiEnabled,
  readWebuiExposure,
  readWebuiSettings,
  rotateWebuiAccessKey,
  setWebuiExposure
} from '../../main/webui/webui-settings-store'
import { readWsFallbackPort } from '../../main/runtime/rpc/transports/websocket/ws-fallback-port-store'
import { DEFAULT_WS_PORT } from '../../main/runtime/rpc/server/runtime-rpc-pairing-types'
import {
  webuiEntryUrl,
  webuiExposureIsNetworkExposed,
  webuiNetworkHosts,
  WEBUI_BIND_ENV,
  WEBUI_PUBLIC_URL_ENV,
  WebuiExposureError,
  type WebuiExposure
} from '../../main/webui/webui-exposure'

type WebuiStatusResult = {
  enabled: boolean
  /** The URL to hand to a browser: the configured public address, else a reachable interface. */
  url: string | null
  localUrl: string | null
  /** Null while the listener stays on this computer only. */
  networkUrl: string | null
  bind: string | null
  publicUrl: string | null
  port: number | null
  /** Endpoint the running listener advertises, or null when nothing is serving this profile. */
  endpoint: string | null
  running: boolean
  /** The saved bind is not what the running listener answers on; a restart is owed. */
  needsRestart: boolean
  enabledAt: number | null
}

const CLEAR_EXPOSURE_VALUES = new Set(['none', 'off', 'clear', 'unset', 'local', 'loopback'])

function toInvalidArgument(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error)
  throw new RuntimeClientError('invalid_argument', message)
}

/** `--bind none` and `--public-url none` return a field to the host default. */
function exposureFlag(
  flags: Map<string, string | boolean>,
  name: string
): string | null | undefined {
  let raw: string | undefined
  try {
    raw = getPresentNonBlankStringFlag(flags, name)
  } catch (error) {
    return toInvalidArgument(error)
  }
  if (raw === undefined) {
    return undefined
  }
  return CLEAR_EXPOSURE_VALUES.has(raw.trim().toLowerCase()) ? null : raw
}

function flagExposurePatch(flags: Map<string, string | boolean>): Partial<WebuiExposure> {
  const bind = exposureFlag(flags, 'bind')
  const publicUrl = exposureFlag(flags, 'public-url')
  return {
    ...(bind !== undefined ? { bind } : {}),
    ...(publicUrl !== undefined ? { publicUrl } : {})
  }
}

function endpointPort(endpoint: string | null): number | null {
  if (!endpoint) {
    return null
  }
  try {
    const port = new URL(endpoint).port
    return port ? Number(port) : DEFAULT_WS_PORT
  } catch {
    return null
  }
}

function endpointHost(endpoint: string | null): string | null {
  if (!endpoint) {
    return null
  }
  try {
    return new URL(endpoint).hostname.replace(/^\[|\]$/g, '')
  } catch {
    return null
  }
}

function publicUrlPort(publicUrl: string | null): number | null {
  if (!publicUrl) {
    return null
  }
  try {
    const url = new URL(publicUrl)
    return url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
  } catch {
    return null
  }
}

function webuiStatus(
  userDataPath: string,
  flags: Map<string, string | boolean>
): WebuiStatusResult {
  const settings = readWebuiSettings(userDataPath)
  const exposure = readWebuiExposure(userDataPath)
  const metadata = tryReadMetadata(userDataPath)
  const running = isProcessRunning(metadata?.pid) && Boolean(metadata?.authToken)
  const endpoint = running ? (findTransport(metadata!, 'websocket')?.endpoint ?? null) : null
  const port =
    flagPort(flags) ??
    publicUrlPort(exposure.publicUrl) ??
    endpointPort(endpoint) ??
    readWsFallbackPort(userDataPath) ??
    DEFAULT_WS_PORT
  const accessKey = settings.accessKey
  const loopbackExposure: WebuiExposure = { bind: null, publicUrl: null }
  const localUrl = webuiEntryUrl({
    exposure: loopbackExposure,
    accessKey,
    host: '127.0.0.1',
    port
  })
  const exposed = webuiExposureIsNetworkExposed(exposure)
  const networkUrl =
    exposed && accessKey
      ? webuiEntryUrl({
          exposure,
          accessKey,
          host: exposure.bind === '0.0.0.0' ? (webuiNetworkHosts()[0] ?? '0.0.0.0') : exposure.bind,
          port
        })
      : null
  const boundHost = endpointHost(endpoint)
  return {
    enabled: isWebuiEnabled(userDataPath),
    url: networkUrl ?? localUrl,
    localUrl,
    networkUrl,
    bind: exposure.bind,
    publicUrl: exposure.publicUrl,
    port,
    endpoint,
    running,
    // A saved network bind only applies once the listener starts on it.
    needsRestart: exposed && running && boundHost !== null && boundHost === '127.0.0.1',
    enabledAt: settings.enabledAt ?? null
  }
}

function flagPort(flags: Map<string, string | boolean>): number | undefined {
  try {
    return getOptionalPositiveIntegerFlag(flags, 'port')
  } catch (error) {
    return toInvalidArgument(error)
  }
}

function printWebuiStatus(result: WebuiStatusResult, json: boolean): void {
  if (json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  if (!result.enabled) {
    console.log('WebUI is disabled. Run `orca webui on` to enable browser access.')
    return
  }
  const lines = [
    `WebUI enabled${result.enabledAt ? ` since ${new Date(result.enabledAt).toJSON()}` : ''}.`
  ]
  if (result.localUrl) {
    lines.push(`  Local:   ${result.localUrl}`)
  }
  if (result.networkUrl) {
    lines.push(`  Network: ${result.networkUrl}`)
  }
  if (result.publicUrl) {
    lines.push(`  Public URL: ${result.publicUrl} (${WEBUI_PUBLIC_URL_ENV} or --public-url)`)
  }
  if (result.bind) {
    lines.push(`  Bind: ${result.bind} (${WEBUI_BIND_ENV} overrides it for one start)`)
  }
  const wantsNetwork = Boolean(result.networkUrl)
  if (!result.running && wantsNetwork) {
    lines.push('  Orca is not serving this profile; start it with `orca serve` to apply the bind.')
  } else if (result.running && result.needsRestart) {
    lines.push(
      `  The running listener is on ${result.endpoint}; restart Orca so it answers on ${result.bind}.`
    )
  } else if (result.running && result.networkUrl) {
    lines.push(
      `  Listening on ${result.endpoint}; a browser on the network holding this URL can open it.`
    )
  }
  lines.push('Rotate the key with `orca webui rotate`; disable with `orca webui off`.')
  console.log(lines.join('\n'))
}

function requireKeyPresent(userDataPath: string): string {
  const key = readWebuiSettings(userDataPath).accessKey
  if (!key) {
    throw new RuntimeClientError('not_found', 'WebUI is disabled. Run `orca webui on` first.')
  }
  return key
}

export const WEBUI_HANDLERS: Record<string, CommandHandler> = {
  webui: async ({ flags, json }) => {
    const userDataPath = resolveLaunchUserDataPath()
    printWebuiStatus(webuiStatus(userDataPath, flags), json)
  },
  'webui on': async ({ flags, json }) => {
    const userDataPath = resolveLaunchUserDataPath()
    const patch = flagExposurePatch(flags)
    try {
      if (Object.keys(patch).length > 0) {
        setWebuiExposure(userDataPath, patch)
      }
    } catch (error) {
      if (error instanceof WebuiExposureError) {
        toInvalidArgument(error)
      }
      throw error
    }
    ensureWebuiAccessKey(userDataPath)
    printWebuiStatus(webuiStatus(userDataPath, flags), json)
  },
  'webui rotate': async ({ flags, json }) => {
    const userDataPath = resolveLaunchUserDataPath()
    requireKeyPresent(userDataPath)
    rotateWebuiAccessKey(userDataPath)
    printWebuiStatus(webuiStatus(userDataPath, flags), json)
  },
  'webui off': async ({ json }) => {
    const userDataPath = resolveLaunchUserDataPath()
    const result = { enabled: false, removed: disableWebui(userDataPath) }
    if (json) {
      console.log(JSON.stringify(result, null, 2))
      return
    }
    console.log(
      result.removed ? 'WebUI disabled; the access key was removed.' : 'WebUI was already disabled.'
    )
  }
}

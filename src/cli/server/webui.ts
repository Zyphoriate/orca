import type { CommandHandler } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { resolveLaunchUserDataPath } from '../runtime/profile/launch-user-data-path'
import {
  disableWebui,
  ensureWebuiAccessKey,
  isWebuiEnabled,
  readWebuiSettings,
  rotateWebuiAccessKey
} from '../../main/webui/webui-settings-store'
import { DEFAULT_WS_PORT } from '../../main/runtime/rpc/server/runtime-rpc-pairing-types'

type WebuiStatusResult = {
  enabled: boolean
  /** Same-origin WebUI entry: the bundled web client mints its own pairing offer. */
  url: string | null
  enabledAt: number | null
}

function webuiEntryUrl(accessKey: string | undefined): string | null {
  if (!accessKey) {
    return null
  }
  return `http://127.0.0.1:${DEFAULT_WS_PORT}/web-index.html?k=${accessKey}`
}

function readWebuiStatus(userDataPath: string, url: string | null): WebuiStatusResult {
  return {
    enabled: isWebuiEnabled(userDataPath),
    url,
    enabledAt: readWebuiSettings(userDataPath).enabledAt ?? null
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
  if (result.url) {
    lines.push('Open in a browser on this machine or an allowed remote client:', result.url)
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
  webui: async ({ json }) => {
    const userDataPath = resolveLaunchUserDataPath()
    printWebuiStatus(
      readWebuiStatus(userDataPath, webuiEntryUrl(readWebuiSettings(userDataPath).accessKey)),
      json
    )
  },
  'webui on': async ({ json }) => {
    const userDataPath = resolveLaunchUserDataPath()
    const key = ensureWebuiAccessKey(userDataPath)
    printWebuiStatus(readWebuiStatus(userDataPath, webuiEntryUrl(key)), json)
  },
  'webui rotate': async ({ json }) => {
    const userDataPath = resolveLaunchUserDataPath()
    requireKeyPresent(userDataPath)
    const key = rotateWebuiAccessKey(userDataPath)
    printWebuiStatus(readWebuiStatus(userDataPath, webuiEntryUrl(key)), json)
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

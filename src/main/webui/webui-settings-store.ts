import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { writeDurableSecureJsonFile } from '../../shared/secure-storage/secure-file'

export const WEBUI_SETTINGS_FILE = 'webui-settings.json'

export type WebuiSettingsRecord = {
  /** Grants full runtime access to anyone holding it; rotate with `orca webui rotate`. */
  accessKey?: string
  /** Stamp distinguishing "operator never enabled WebUI" from a lost key. */
  enabled?: true
  enabledAt?: number
}

export function webuiSettingsPath(userDataPath: string): string {
  return join(userDataPath, WEBUI_SETTINGS_FILE)
}

export function readWebuiSettings(userDataPath: string): WebuiSettingsRecord {
  try {
    const parsed: unknown = JSON.parse(readFileSync(webuiSettingsPath(userDataPath), 'utf8'))
    if (!isRecord(parsed)) {
      return {}
    }
    return {
      ...(typeof parsed.accessKey === 'string' && parsed.accessKey.length > 0
        ? { accessKey: parsed.accessKey }
        : {}),
      ...(parsed.enabled === true ? { enabled: true as const } : {}),
      ...(typeof parsed.enabledAt === 'number' && Number.isFinite(parsed.enabledAt)
        ? { enabledAt: parsed.enabledAt }
        : {})
    }
  } catch {
    return {}
  }
}

/** Mint the access key on first enable; a missing key with enabled stays disabled until rotate. */
export function ensureWebuiAccessKey(userDataPath: string): string {
  const settings = readWebuiSettings(userDataPath)
  if (settings.accessKey) {
    return settings.accessKey
  }
  const key = randomBytes(24).toString('hex')
  try {
    writeDurableSecureJsonFile(webuiSettingsPath(userDataPath), {
      ...settings,
      enabled: true,
      enabledAt: Date.now(),
      accessKey: key
    })
  } catch (error) {
    console.error('[webui] Failed to persist the WebUI access key:', error)
    throw error
  }
  return key
}

export function rotateWebuiAccessKey(userDataPath: string): string {
  const settings = readWebuiSettings(userDataPath)
  const key = randomBytes(24).toString('hex')
  writeDurableSecureJsonFile(webuiSettingsPath(userDataPath), {
    ...settings,
    enabled: true,
    enabledAt: Date.now(),
    accessKey: key
  })
  return key
}

export function disableWebui(userDataPath: string): boolean {
  const settings = readWebuiSettings(userDataPath)
  if (!settings.accessKey && settings.enabled !== true) {
    return false
  }
  writeDurableSecureJsonFile(webuiSettingsPath(userDataPath), {})
  return true
}

export function isWebuiEnabled(userDataPath: string): boolean {
  const settings = readWebuiSettings(userDataPath)
  return settings.enabled === true && typeof settings.accessKey === 'string'
}

export function webuiAccessKeyMatches(userDataPath: string, presented: string): boolean {
  const expected = readWebuiSettings(userDataPath).accessKey
  if (!expected) {
    return false
  }
  const presentedBuffer = Buffer.from(presented)
  const expectedBuffer = Buffer.from(expected)
  if (presentedBuffer.length !== expectedBuffer.length) {
    return false
  }
  return timingSafeEqual(presentedBuffer, expectedBuffer)
}

import { readFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { writeDurableSecureJsonFile } from '../../shared/secure-storage/secure-file'
import {
  normalizeWebuiBind,
  normalizeWebuiPublicUrl,
  webuiListenerBindHost,
  WEBUI_BIND_ENV,
  WEBUI_PUBLIC_URL_ENV,
  WebuiExposureError,
  type WebuiExposure
} from './webui-exposure'

export const WEBUI_SETTINGS_FILE = 'webui-settings.json'

export type WebuiSettingsRecord = Partial<WebuiExposure> & {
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
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(webuiSettingsPath(userDataPath), 'utf8'))
  } catch {
    return {}
  }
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
      : {}),
    ...webuiExposureFields(parsed)
  }
}

/** Values an operator hand-edited into the file are dropped when they cannot be honored. */
function webuiExposureFields(parsed: Record<string, unknown>): WebuiExposure {
  return {
    bind: readWebuiExposureValue(() => {
      const raw = typeof parsed.bind === 'string' ? parsed.bind.trim() : ''
      return raw ? normalizeWebuiBind(raw) : null
    }),
    publicUrl: readWebuiExposureValue(() => {
      const raw = typeof parsed.publicUrl === 'string' ? parsed.publicUrl.trim() : ''
      return raw ? normalizeWebuiPublicUrl(raw) : null
    })
  }
}

/** Environment wins per field, so a systemd unit or shell can pin one host without rewriting the profile. */
export function readWebuiExposure(
  userDataPath: string,
  env: NodeJS.ProcessEnv = process.env
): WebuiExposure {
  const settings = readWebuiSettings(userDataPath)
  return {
    bind:
      readWebuiExposureValue(() => {
        const raw = env[WEBUI_BIND_ENV]?.trim()
        return raw ? normalizeWebuiBind(raw) : null
      }) ??
      settings.bind ??
      null,
    publicUrl:
      readWebuiExposureValue(() => {
        const raw = env[WEBUI_PUBLIC_URL_ENV]?.trim()
        return raw ? normalizeWebuiPublicUrl(raw) : null
      }) ??
      settings.publicUrl ??
      null
  }
}

/** Interface the runtime listener must bind for LAN browsers, or null to keep the host default. */
export function webuiServeBindHost(userDataPath: string): string | null {
  if (!isWebuiEnabled(userDataPath)) {
    return null
  }
  return webuiListenerBindHost(readWebuiExposure(userDataPath))
}

function readWebuiExposureValue(read: () => string | null): string | null {
  try {
    return read()
  } catch (error) {
    if (error instanceof WebuiExposureError) {
      console.warn(`[webui] ignoring an invalid exposure value: ${error.message}`)
    } else {
      console.error('[webui] Failed to read the exposure setting:', error)
    }
    return null
  }
}

/** Persist exposure for the next start; an empty value returns that field to the host's own default. */
export function setWebuiExposure(
  userDataPath: string,
  exposure: Partial<WebuiExposure>
): WebuiSettingsRecord {
  const settings = readWebuiSettings(userDataPath)
  const next: WebuiSettingsRecord = {
    ...settings,
    bind:
      exposure.bind === undefined
        ? settings.bind
        : keepWebuiValue(exposure.bind, normalizeWebuiBind),
    publicUrl:
      exposure.publicUrl === undefined
        ? settings.publicUrl
        : keepWebuiValue(exposure.publicUrl, normalizeWebuiPublicUrl)
  }
  writeDurableSecureJsonFile(webuiSettingsPath(userDataPath), stripEmptyWebuiValues(next))
  return readWebuiSettings(userDataPath)
}

function keepWebuiValue(raw: string | null | undefined, normalize: (value: string) => string) {
  return raw && raw.trim().length > 0 ? normalize(raw) : null
}

function stripEmptyWebuiValues(
  record: WebuiSettingsRecord
): Omit<WebuiSettingsRecord, 'bind' | 'publicUrl'> & { bind?: string; publicUrl?: string } {
  const { bind, publicUrl, ...rest } = record
  return { ...rest, ...(bind ? { bind } : {}), ...(publicUrl ? { publicUrl } : {}) }
}

/** Mint the access key on first enable; a missing key with enabled stays disabled until rotate. */
export function ensureWebuiAccessKey(userDataPath: string): string {
  const settings = readWebuiSettings(userDataPath)
  if (settings.accessKey) {
    return settings.accessKey
  }
  const key = randomBytes(24).toString('hex')
  try {
    writeDurableSecureJsonFile(
      webuiSettingsPath(userDataPath),
      stripEmptyWebuiValues({ ...settings, enabled: true, enabledAt: Date.now(), accessKey: key })
    )
  } catch (error) {
    console.error('[webui] Failed to persist the WebUI access key:', error)
    throw error
  }
  return key
}

export function rotateWebuiAccessKey(userDataPath: string): string {
  const settings = readWebuiSettings(userDataPath)
  const key = randomBytes(24).toString('hex')
  writeDurableSecureJsonFile(
    webuiSettingsPath(userDataPath),
    stripEmptyWebuiValues({ ...settings, enabled: true, enabledAt: Date.now(), accessKey: key })
  )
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
  return webuiPresentedKeyMatches(readWebuiSettings(userDataPath).accessKey, presented)
}

export function webuiPresentedKeyMatches(expected: string | undefined, presented: string): boolean {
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

export type WebuiAccessKeySnapshot = {
  key: string | null
  /** Identity of the file the key came from; a rewrite publishes a different one. */
  stamp: string
}

/**
 * Read the access key off the event loop, for the browser bootstrap route that shares this
 * process with every terminal. writeDurableSecureJsonFile publishes by rename, so a rotate or
 * disable from the CLI always moves inode and mtime: a caller may cache on that stamp.
 */
export async function readWebuiAccessKeySnapshot(
  userDataPath: string
): Promise<WebuiAccessKeySnapshot> {
  try {
    const handle = await open(webuiSettingsPath(userDataPath), 'r')
    try {
      const [stat, contents] = await Promise.all([handle.stat(), handle.readFile('utf8')])
      return {
        key: parseWebuiAccessKey(contents),
        stamp: `${String(stat.ino)}:${String(stat.mtimeMs)}:${String(stat.size)}`
      }
    } finally {
      await handle.close()
    }
  } catch {
    return { key: null, stamp: '' }
  }
}

function parseWebuiAccessKey(contents: string): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(contents)
  } catch {
    return null
  }
  if (!isRecord(parsed) || typeof parsed.accessKey !== 'string') {
    return null
  }
  return parsed.accessKey.length > 0 ? parsed.accessKey : null
}

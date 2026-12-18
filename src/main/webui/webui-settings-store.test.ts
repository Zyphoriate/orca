import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  disableWebui,
  ensureWebuiAccessKey,
  isWebuiEnabled,
  readWebuiExposure,
  readWebuiSettings,
  rotateWebuiAccessKey,
  setWebuiExposure,
  webuiAccessKeyMatches,
  webuiServeBindHost
} from './webui-settings-store'
import { webuiEntryUrl, webuiExposureIsNetworkExposed } from './webui-exposure'

const userDataDir = mkdtempSync(join(tmpdir(), 'orca-webui-store-'))

afterAll(() => {
  rmSync(userDataDir, { recursive: true, force: true })
})

describe('webui settings store', () => {
  it('mints a durable key on enable and validates only the exact key', () => {
    expect(isWebuiEnabled(userDataDir)).toBe(false)
    const key = ensureWebuiAccessKey(userDataDir)
    expect(key).toMatch(/^[0-9a-f]{48}$/)
    expect(isWebuiEnabled(userDataDir)).toBe(true)
    expect(webuiAccessKeyMatches(userDataDir, key)).toBe(true)
    expect(webuiAccessKeyMatches(userDataDir, `${key}0`)).toBe(false)
    expect(webuiAccessKeyMatches(userDataDir, 'x'.repeat(48))).toBe(false)
    expect(webuiAccessKeyMatches(userDataDir, '')).toBe(false)
    // The key survives restarts through the hardened file.
    expect(readWebuiSettings(userDataDir).accessKey).toBe(key)
    const persisted: { accessKey?: string; enabled?: boolean } = JSON.parse(
      readFileSync(join(userDataDir, 'webui-settings.json'), 'utf8')
    )
    expect(persisted.enabled).toBe(true)
    expect(persisted.accessKey).toBe(key)
  })

  it('rotate replaces the key so the old one stops validating', () => {
    const first = readWebuiSettings(userDataDir).accessKey ?? ''
    const second = rotateWebuiAccessKey(userDataDir)
    expect(second).toMatch(/^[0-9a-f]{48}$/)
    expect(second).not.toBe(first)
    expect(webuiAccessKeyMatches(userDataDir, first)).toBe(false)
    expect(webuiAccessKeyMatches(userDataDir, second)).toBe(true)
  })

  it('disable clears the key so nothing validates afterwards', () => {
    expect(disableWebui(userDataDir)).toBe(true)
    expect(isWebuiEnabled(userDataDir)).toBe(false)
    expect(webuiAccessKeyMatches(userDataDir, readWebuiSettings(userDataDir).accessKey ?? '')).toBe(
      false
    )
    expect(disableWebui(userDataDir)).toBe(false)
  })
})

describe('webui network exposure', () => {
  const exposureDir = mkdtempSync(join(tmpdir(), 'orca-webui-exposure-'))

  afterAll(() => {
    rmSync(exposureDir, { recursive: true, force: true })
  })

  it('persists a LAN bind and public URL, and builds the entry from the public URL', () => {
    const key = ensureWebuiAccessKey(exposureDir)
    setWebuiExposure(exposureDir, { bind: 'lan', publicUrl: 'http://192.168.1.20:6768/' })
    const persisted: { bind?: string; publicUrl?: string } = JSON.parse(
      readFileSync(join(exposureDir, 'webui-settings.json'), 'utf8')
    )
    expect(persisted.bind).toBe('0.0.0.0')
    expect(persisted.publicUrl).toBe('http://192.168.1.20:6768')

    const exposure = readWebuiExposure(exposureDir, {})
    expect(webuiExposureIsNetworkExposed(exposure)).toBe(true)
    expect(webuiServeBindHost(exposureDir)).toBe('0.0.0.0')
    expect(webuiEntryUrl({ exposure, accessKey: key, host: '0.0.0.0', port: 6768 })).toBe(
      `http://192.168.1.20:6768/web-index.html?k=${key}`
    )
  })

  it('overrides each saved field from the environment and ignores values it cannot honor', () => {
    const base = { ORCA_WEBUI_PUBLIC_URL: '', ORCA_WEBUI_BIND: '' }
    expect(readWebuiExposure(exposureDir, { ...base, ORCA_WEBUI_BIND: '127.0.0.1' })).toEqual({
      bind: '127.0.0.1',
      publicUrl: 'http://192.168.1.20:6768'
    })
    expect(
      readWebuiExposure(exposureDir, {
        ...base,
        ORCA_WEBUI_PUBLIC_URL: 'https://orca.example.com/orca/'
      })
    ).toEqual({ bind: '0.0.0.0', publicUrl: 'https://orca.example.com/orca' })
    // Hostnames and credential-bearing URLs would bind or advertise the wrong thing.
    expect(
      readWebuiExposure(exposureDir, { ...base, ORCA_WEBUI_BIND: 'orca.example.com' }).bind
    ).toBe('0.0.0.0')
    expect(
      readWebuiExposure(exposureDir, {
        ...base,
        ORCA_WEBUI_PUBLIC_URL: 'https://user:pw@orca.example.com/?k=1#x'
      }).publicUrl
    ).toBe('http://192.168.1.20:6768')
  })

  it('stays loopback-only for a local bind and forgets exposure on disable', () => {
    setWebuiExposure(exposureDir, { bind: 'local', publicUrl: null })
    expect(webuiServeBindHost(exposureDir)).toBeNull()
    expect(readWebuiExposure(exposureDir, {})).toEqual({ bind: '127.0.0.1', publicUrl: null })
    expect(
      webuiEntryUrl({ exposure: readWebuiExposure(exposureDir, {}), accessKey: undefined })
    ).toBeNull()
    disableWebui(exposureDir)
    expect(readWebuiExposure(exposureDir, {})).toEqual({ bind: null, publicUrl: null })
    expect(webuiServeBindHost(exposureDir)).toBeNull()
  })
})

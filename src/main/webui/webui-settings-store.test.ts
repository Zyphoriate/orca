import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  disableWebui,
  ensureWebuiAccessKey,
  isWebuiEnabled,
  readWebuiSettings,
  rotateWebuiAccessKey,
  webuiAccessKeyMatches
} from './webui-settings-store'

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
    const persisted = JSON.parse(
      readFileSync(join(userDataDir, 'webui-settings.json'), 'utf8')
    ) as {
      accessKey?: string
      enabled?: boolean
    }
    expect(persisted.enabled).toBe(true)
    expect(persisted.accessKey).toBe(key)
  })

  it('rotate replaces the key so the old one stops validating', () => {
    const first = readWebuiSettings(userDataDir).accessKey as string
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

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  disableWebui,
  ensureWebuiAccessKey,
  rotateWebuiAccessKey
} from '../../../../shared/webui/webui-settings-store'
import {
  createWebuiOfferForHost,
  webuiKeyValidator,
  webuiTransportOptions
} from './webui-transport-options'
import type { WebuiOfferRequest } from './runtime-rpc-pairing-types'
import type { RuntimePairingReach } from '../../../../shared/remote-runtime/pairing/runtime-pairing-reach'

const ACCESS_KEY = 'a'.repeat(48)

describe('webuiTransportOptions', () => {
  it('resolves the advertised address from exposure before the forged Host header', async () => {
    const requests: WebuiOfferRequest[] = []
    const webui = webuiTransportOptions({
      userDataPath: '/orca-webui-transport-test',
      enableWebui: true,
      webuiExposure: { bind: '0.0.0.0', publicUrl: 'https://orca.example.com' },
      createWebuiOffer: async (request) => {
        requests.push(request)
        return { available: true, pairingUrl: 'orca://pair?code=Zm9v' }
      }
    }).webui
    expect(webui).toBeTruthy()
    await webui!.offer(ACCESS_KEY, { requestHost: '10.0.0.5:6768', offComputer: true })
    expect(requests[0]).toEqual({
      accessKey: ACCESS_KEY,
      address: 'https://orca.example.com',
      offComputer: true
    })
  })

  it('falls back to the address the browser dialled, and stays local on loopback', async () => {
    const requests: WebuiOfferRequest[] = []
    const webui = webuiTransportOptions({
      userDataPath: '/orca-webui-transport-test',
      enableWebui: true,
      webuiExposure: { bind: '0.0.0.0', publicUrl: null },
      createWebuiOffer: async (request) => {
        requests.push(request)
        return { available: true, pairingUrl: 'orca://pair?code=Zm9v' }
      }
    }).webui
    await webui!.offer(ACCESS_KEY, { requestHost: '192.168.1.20:6768', offComputer: true })
    await webui!.offer(ACCESS_KEY, { requestHost: '127.0.0.1:6768', offComputer: false })
    expect(requests.map((request) => request.address)).toEqual([
      '192.168.1.20:6768',
      '127.0.0.1:6768'
    ])
    expect(requests.map((request) => request.offComputer)).toEqual([true, false])
  })

  it('offers nothing while the WebUI is disabled', () => {
    expect(
      webuiTransportOptions({
        userDataPath: '/orca-webui-transport-test',
        enableWebui: false,
        createWebuiOffer: async () => ({ available: true, pairingUrl: 'orca://pair?code=Zm9v' })
      }).webui
    ).toBeUndefined()
  })
})

describe('webuiKeyValidator', () => {
  const profile = mkdtempSync(join(tmpdir(), 'orca-webui-key-'))

  afterAll(() => {
    rmSync(profile, { recursive: true, force: true })
  })

  it('checks the presented key against the profile, not its settings file path', async () => {
    const accessKey = ensureWebuiAccessKey(profile)
    const webui = webuiTransportOptions({
      userDataPath: profile,
      enableWebui: true,
      createWebuiOffer: async () => ({ available: true, pairingUrl: 'orca://pair?code=Zm9v' })
    }).webui
    expect(await webui!.keyMatches(accessKey)).toBe(true)
    expect(await webui!.keyMatches(`${accessKey}0`)).toBe(false)
    expect(await webui!.keyMatches('b'.repeat(48))).toBe(false)
  })

  it('drops the cached key the moment another process rotates or disables it', async () => {
    const accessKey = ensureWebuiAccessKey(profile)
    const keyMatches = webuiKeyValidator(profile)
    expect(await keyMatches(accessKey)).toBe(true)
    // A second call proves the cache is warm, so the next assertion tests invalidation only.
    expect(await keyMatches(accessKey)).toBe(true)
    const rotated = rotateWebuiAccessKey(profile)
    expect(await keyMatches(accessKey)).toBe(false)
    expect(await keyMatches(rotated)).toBe(true)
    disableWebui(profile)
    expect(await keyMatches(rotated)).toBe(false)
    ensureWebuiAccessKey(profile)
  })
})

describe('createWebuiOfferForHost', () => {
  type OfferArgs = { address?: string | null; reach?: RuntimePairingReach }

  async function mint(request: WebuiOfferRequest): Promise<OfferArgs | null> {
    let seen: OfferArgs | null = null
    const result = await createWebuiOfferForHost(
      async (presented) => presented === ACCESS_KEY,
      request,
      (args) => {
        seen = { address: args.address ?? null, reach: args.reach }
        return {
          available: true,
          pairingUrl: 'orca://pair?code=Zm9v',
          endpoint: 'ws://h:1',
          deviceId: 'd'
        }
      }
    )
    return result.available ? seen : null
  }

  it('records a network browser so its device may reconnect off this machine', async () => {
    expect(
      await mint({ accessKey: ACCESS_KEY, address: '192.168.1.20:6768', offComputer: true })
    ).toEqual({ address: '192.168.1.20:6768', reach: 'network' })
    // An SSH port-forward arrives from loopback: its device must stay this-computer.
    expect(await mint({ accessKey: ACCESS_KEY, address: null, offComputer: false })).toEqual({
      address: null,
      reach: 'this-computer'
    })
  })

  it('mints nothing for a wrong access key', async () => {
    const result = await createWebuiOfferForHost(
      async (presented) => presented === ACCESS_KEY,
      { accessKey: 'b'.repeat(48), address: '192.168.1.20:6768', offComputer: true },
      () => ({
        available: true,
        pairingUrl: 'orca://pair?code=Zm9v',
        endpoint: 'ws://h:1',
        deviceId: 'd'
      })
    )
    expect(result).toMatchObject({ available: false, reason: 'unauthorized' })
  })
})

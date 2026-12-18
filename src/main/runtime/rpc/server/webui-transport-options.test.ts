import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { ensureWebuiAccessKey } from '../../../webui/webui-settings-store'
import { createWebuiOfferForHost, webuiTransportOptions } from './webui-transport-options'
import type { WebuiOfferRequest } from './runtime-rpc-pairing-types'
import type { RuntimePairingReach } from '../../../../shared/remote-runtime/pairing/runtime-pairing-reach'

const ACCESS_KEY = 'a'.repeat(48)

describe('webuiTransportOptions', () => {
  it('resolves the advertised address from exposure before the forged Host header', () => {
    const requests: WebuiOfferRequest[] = []
    const webui = webuiTransportOptions({
      userDataPath: '/orca-webui-transport-test',
      enableWebui: true,
      webuiExposure: { bind: '0.0.0.0', publicUrl: 'https://orca.example.com' },
      createWebuiOffer: (request) => {
        requests.push(request)
        return { available: true, pairingUrl: 'orca://pair?code=Zm9v' }
      }
    }).webui
    expect(webui).toBeTruthy()
    webui!.offer(ACCESS_KEY, { requestHost: '10.0.0.5:6768', offComputer: true })
    expect(requests[0]).toEqual({
      accessKey: ACCESS_KEY,
      address: 'https://orca.example.com',
      offComputer: true
    })
  })

  it('falls back to the address the browser dialled, and stays local on loopback', () => {
    const requests: WebuiOfferRequest[] = []
    const webui = webuiTransportOptions({
      userDataPath: '/orca-webui-transport-test',
      enableWebui: true,
      webuiExposure: { bind: '0.0.0.0', publicUrl: null },
      createWebuiOffer: (request) => {
        requests.push(request)
        return { available: true, pairingUrl: 'orca://pair?code=Zm9v' }
      }
    }).webui
    webui!.offer(ACCESS_KEY, { requestHost: '192.168.1.20:6768', offComputer: true })
    webui!.offer(ACCESS_KEY, { requestHost: '127.0.0.1:6768', offComputer: false })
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
        createWebuiOffer: () => ({ available: true, pairingUrl: 'orca://pair?code=Zm9v' })
      }).webui
    ).toBeUndefined()
  })
})

describe('webuiKeyValidator', () => {
  const profile = mkdtempSync(join(tmpdir(), 'orca-webui-key-'))

  afterAll(() => {
    rmSync(profile, { recursive: true, force: true })
  })

  it('checks the presented key against the profile, not its settings file path', () => {
    const accessKey = ensureWebuiAccessKey(profile)
    const webui = webuiTransportOptions({
      userDataPath: profile,
      enableWebui: true,
      createWebuiOffer: () => ({ available: true, pairingUrl: 'orca://pair?code=Zm9v' })
    }).webui
    expect(webui!.keyMatches(accessKey)).toBe(true)
    expect(webui!.keyMatches(`${accessKey}0`)).toBe(false)
    expect(webui!.keyMatches('b'.repeat(48))).toBe(false)
  })
})

describe('createWebuiOfferForHost', () => {
  type OfferArgs = { address?: string | null; reach?: RuntimePairingReach }

  function mint(request: WebuiOfferRequest): OfferArgs | null {
    let seen: OfferArgs | null = null
    const result = createWebuiOfferForHost(
      (presented) => presented === ACCESS_KEY,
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

  it('records a network browser so its device may reconnect off this machine', () => {
    expect(
      mint({ accessKey: ACCESS_KEY, address: '192.168.1.20:6768', offComputer: true })
    ).toEqual({ address: '192.168.1.20:6768', reach: 'network' })
    // An SSH port-forward arrives from loopback: its device must stay this-computer.
    expect(mint({ accessKey: ACCESS_KEY, address: null, offComputer: false })).toEqual({
      address: null,
      reach: 'this-computer'
    })
  })

  it('mints nothing for a wrong access key', () => {
    const result = createWebuiOfferForHost(
      (presented) => presented === ACCESS_KEY,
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

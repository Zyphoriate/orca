import { describe, expect, it } from 'vitest'
import {
  normalizeWebuiBind,
  normalizeWebuiPublicUrl,
  normalizeWebuiRequestHost,
  webuiEntryUrl,
  webuiExposureIsNetworkExposed,
  webuiListenerBindHost,
  webuiOfferAddress,
  WebuiExposureError
} from './webui-exposure'

const KEY = 'a'.repeat(48)

describe('normalizeWebuiBind', () => {
  it('accepts literals and the documented aliases only', () => {
    expect(normalizeWebuiBind('0.0.0.0')).toBe('0.0.0.0')
    expect(normalizeWebuiBind(' 192.168.1.20 ')).toBe('192.168.1.20')
    expect(normalizeWebuiBind('lan')).toBe('0.0.0.0')
    expect(normalizeWebuiBind('LOCAL')).toBe('127.0.0.1')
    expect(() => normalizeWebuiBind('orca.example.com')).toThrow(WebuiExposureError)
    expect(() => normalizeWebuiBind('fe80::1%eth0')).toThrow(WebuiExposureError)
  })
})

describe('normalizeWebuiPublicUrl', () => {
  it('keeps one origin and path prefix, dropping what would leak or misreach', () => {
    expect(normalizeWebuiPublicUrl('http://192.168.1.20:6768/')).toBe('http://192.168.1.20:6768')
    expect(normalizeWebuiPublicUrl('https://orca.example.com/orca')).toBe(
      'https://orca.example.com/orca'
    )
    expect(normalizeWebuiPublicUrl('192.168.1.20:6768')).toBe('http://192.168.1.20:6768')
    expect(() => normalizeWebuiPublicUrl('ws://orca.example.com')).toThrow(WebuiExposureError)
    expect(() => normalizeWebuiPublicUrl('ftp://orca.example.com')).toThrow(WebuiExposureError)
    expect(() => normalizeWebuiPublicUrl('https://user:pw@orca.example.com')).toThrow(
      WebuiExposureError
    )
    expect(() => normalizeWebuiPublicUrl('https://orca.example.com/?k=secret')).toThrow(
      WebuiExposureError
    )
    expect(() => normalizeWebuiPublicUrl('http://0.0.0.0:6768')).toThrow(WebuiExposureError)
  })

  it('round-trips a normalized value unchanged', () => {
    const once = normalizeWebuiPublicUrl('HTTPS://Orca.Example.COM/base/')
    expect(normalizeWebuiPublicUrl(once)).toBe(once)
    expect(once).toBe('https://orca.example.com/base')
  })
})

describe('webui network exposure', () => {
  it('binds a network interface only when the address is not loopback', () => {
    expect(webuiListenerBindHost({ bind: '0.0.0.0', publicUrl: null })).toBe('0.0.0.0')
    expect(webuiListenerBindHost({ bind: '127.0.0.1', publicUrl: null })).toBeNull()
    expect(webuiListenerBindHost({ bind: '::1', publicUrl: null })).toBeNull()
    expect(webuiExposureIsNetworkExposed({ bind: null, publicUrl: 'http://localhost:6768' })).toBe(
      false
    )
    expect(
      webuiExposureIsNetworkExposed({ bind: null, publicUrl: 'http://192.168.1.9:6768' })
    ).toBe(true)
  })

  it('advertises the configured public URL ahead of the Host header', () => {
    expect(
      webuiOfferAddress({ bind: null, publicUrl: 'https://orca.example.com' }, '10.0.0.5:6768')
    ).toBe('https://orca.example.com')
    expect(webuiOfferAddress({ bind: null, publicUrl: null }, '10.0.0.5:6768')).toBe(
      '10.0.0.5:6768'
    )
    // A wildcard or path-carrying Host would advertise an endpoint no client can dial.
    expect(webuiOfferAddress({ bind: null, publicUrl: null }, '0.0.0.0:6768')).toBeNull()
    expect(webuiOfferAddress({ bind: null, publicUrl: null }, 'evil.example/x')).toBeNull()
    expect(normalizeWebuiRequestHost('[::1]:6768')).toBe('[::1]:6768')
  })

  it('builds the entry URL from the public URL, the live endpoint, then the bind address', () => {
    expect(
      webuiEntryUrl({
        exposure: { bind: '0.0.0.0', publicUrl: 'https://orca.example.com/orca' },
        accessKey: KEY,
        endpoint: 'ws://192.168.1.20:6768'
      })
    ).toBe(`https://orca.example.com/orca/web-index.html?k=${KEY}`)
    expect(
      webuiEntryUrl({
        exposure: { bind: '0.0.0.0', publicUrl: null },
        accessKey: KEY,
        endpoint: 'ws://0.0.0.0:6769'
      })
    ).toBe(`http://127.0.0.1:6769/web-index.html?k=${KEY}`)
    expect(
      webuiEntryUrl({
        exposure: { bind: '192.168.1.20', publicUrl: null },
        accessKey: KEY,
        port: 6768
      })
    ).toBe(`http://192.168.1.20:6768/web-index.html?k=${KEY}`)
    expect(
      webuiEntryUrl({
        exposure: { bind: null, publicUrl: null },
        accessKey: KEY,
        host: '::1',
        port: 6768
      })
    ).toBe(`http://[::1]:6768/web-index.html?k=${KEY}`)
  })
})

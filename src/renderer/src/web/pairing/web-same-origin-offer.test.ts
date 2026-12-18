import { describe, expect, it } from 'vitest'
import type { WebPairingOffer } from './web-pairing'
import { offerEndpointIsSameOrigin } from './web-same-origin-offer'

const offer = (endpoint: string): WebPairingOffer => ({
  v: 2,
  endpoint,
  deviceToken: 'token',
  publicKeyB64: 'publicKey',
  scope: 'runtime'
})

describe('offerEndpointIsSameOrigin', () => {
  it('accepts the websocket twin of the origin the page loaded from', () => {
    expect(offerEndpointIsSameOrigin(offer('ws://127.0.0.1:6768'), 'http://127.0.0.1:6768')).toBe(
      true
    )
    // A LAN browser dials the address it typed, which is a different host than loopback.
    expect(
      offerEndpointIsSameOrigin(offer('ws://192.168.1.20:6768'), 'http://192.168.1.20:6768/')
    ).toBe(true)
    expect(
      offerEndpointIsSameOrigin(offer('wss://orca.example.com'), 'https://orca.example.com')
    ).toBe(true)
  })

  it('refuses another host, port, or transport family', () => {
    expect(
      offerEndpointIsSameOrigin(offer('ws://192.168.1.21:6768'), 'http://192.168.1.20:6768')
    ).toBe(false)
    expect(
      offerEndpointIsSameOrigin(offer('ws://192.168.1.20:6769'), 'http://192.168.1.20:6768')
    ).toBe(false)
    expect(
      offerEndpointIsSameOrigin(offer('wss://orca.example.com'), 'http://orca.example.com')
    ).toBe(false)
    expect(offerEndpointIsSameOrigin(offer('not-a-url'), 'http://127.0.0.1:6768')).toBe(false)
  })
})

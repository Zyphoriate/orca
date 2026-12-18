import { createServer } from 'node:http'
import { once } from 'node:events'
import { afterAll, describe, expect, it } from 'vitest'
import { createWebuiEntryHandler, webuiOfferContext } from './webui-entry-handler'
import type { WebuiOfferRequestSource } from './webui-entry-handler'
import type { WebuiOfferContext } from '../runtime/rpc/server/webui-transport-options'

const staticHits: string[] = []
const handler = createWebuiEntryHandler({
  staticHandler: (_request, response) => {
    staticHits.push('static')
    response.statusCode = 200
    response.end('static')
  },
  createOffer: async (accessKey) =>
    accessKey === 'a'.repeat(48)
      ? { available: true, pairingUrl: 'orca://pair?code=Zm9v' }
      : { available: false, guidance: 'nope' },
  keyMatches: async (accessKey) => accessKey === 'a'.repeat(48)
})

const server = createServer(handler)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
const baseUrl = `http://127.0.0.1:${address && typeof address === 'object' ? address.port : 0}`

afterAll(() => {
  server.close()
})

async function get(path: string): Promise<{ status: number; body: string }> {
  const response = await fetch(`${baseUrl}${path}`)
  return { status: response.status, body: await response.text() }
}

describe('webui entry handler', () => {
  it('falls through to the static web client for every non-offer path', async () => {
    const response = await get('/web-index.html')
    expect(response.status).toBe(200)
    expect(response.body).toBe('static')
    expect(staticHits).toEqual(['static'])
  })

  it('mints a pairing offer only for the exact access key', async () => {
    const good = await get(`/webui/session?k=${'a'.repeat(48)}`)
    expect(good.status).toBe(200)
    expect(JSON.parse(good.body)).toEqual({ pairingUrl: 'orca://pair?code=Zm9v' })

    expect((await get(`/webui/session?k=${'b'.repeat(48)}`)).status).toBe(401)
    expect((await get('/webui/session')).status).toBe(401)
    // Shape junk never reaches the persisted-key comparison.
    expect((await get(`/webui/session?k=${'%20'.repeat(48)}`)).status).toBe(401)
    expect((await get(`/webui/session?k=${'a'.repeat(48)}extra`)).status).toBe(401)
  })

  it('answers other methods with 405 and keeps no-store on offers', async () => {
    const response = await fetch(`${baseUrl}/webui/session?k=${'a'.repeat(48)}`, {
      method: 'POST'
    })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  })
})

describe('webuiOfferContext', () => {
  const request = (
    remoteAddress: string,
    localAddress: string,
    host: string
  ): WebuiOfferRequestSource => ({
    socket: { remoteAddress, localAddress },
    headers: { host }
  })

  it('carries the dialled Host and flags a browser from another machine', () => {
    const lan = request('192.168.1.7', '192.168.1.20', '192.168.1.20:6768')
    expect(webuiOfferContext(lan)).toEqual({
      requestHost: '192.168.1.20:6768',
      offComputer: true
    } satisfies WebuiOfferContext)
    // A loopback visit and an SSH forward both stay on this computer.
    expect(webuiOfferContext(request('127.0.0.1', '127.0.0.1', '127.0.0.1:6768'))).toEqual({
      requestHost: '127.0.0.1:6768',
      offComputer: false
    })
    expect(webuiOfferContext(request('::1', '::1', 'localhost:6768')).offComputer).toBe(false)
  })
})

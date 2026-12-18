import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { afterAll, describe, expect, it } from 'vitest'
import { createWebuiEntryHandler } from './webui-entry-handler'

const staticHits: string[] = []
const handler = createWebuiEntryHandler({
  staticHandler: (_request, response) => {
    staticHits.push('static')
    response.statusCode = 200
    response.end('static')
  },
  createOffer: (accessKey) =>
    accessKey === 'a'.repeat(48)
      ? { available: true, pairingUrl: 'orca://pair?code=Zm9v' }
      : { available: false, guidance: 'nope' },
  keyMatches: (accessKey) => accessKey === 'a'.repeat(48)
})

const server = createServer(handler)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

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

import { afterEach, describe, expect, it, vi } from 'vitest'
import extractFunction from '../api/extract'
import kvkSearchFunction from '../api/kvk/search'
import sessionFunction from '../api/session'

const extract = extractFunction.fetch
const kvkSearch = kvkSearchFunction.fetch
const session = sessionFunction.fetch

const post = (body: unknown, code = 'geheim') =>
  extract(
    new Request('http://x/api/extract', {
      method: 'POST',
      headers: { 'x-access-code': code },
      body: JSON.stringify(body),
    }),
  )

afterEach(() => vi.unstubAllEnvs())

describe('api-toegang', () => {
  it('is dicht zonder ingestelde code', async () => {
    vi.stubEnv('APP_ACCESS_CODE', '')
    vi.stubEnv('IMPACT_DEV', '')
    expect((await post({})).status).toBe(503)
    expect((await kvkSearch(new Request('http://x/api/kvk/search?q=a'))).status).toBe(503)
    expect(await (await session(new Request('http://x/api/session'))).json()).toMatchObject({
      access: 'not_configured',
    })
  })
  it('weigert een verkeerde code en een ongeldig verzoek', async () => {
    vi.stubEnv('APP_ACCESS_CODE', 'geheim')
    vi.stubEnv('ANTHROPIC_API_KEY', 'nep')
    expect((await post({}, 'fout')).status).toBe(401)
    expect((await post({ mode: 'document', parts: [{ fileId: '../x' }] })).status).toBe(400)
  })
  it('gaat na vijf foute pincodes op slot, ook voor de goede', async () => {
    vi.stubEnv('APP_ACCESS_CODE', '0203')
    const open = async (code: string) =>
      (
        await session(
          new Request('http://x/api/session', {
            headers: { 'x-access-code': code, 'x-real-ip': '10.0.0.9' },
          }),
        )
      ).json()
    expect(await open('0203')).toMatchObject({ access: 'ok' })
    for (let i = 0; i < 5; i += 1) expect(await open('1111')).toMatchObject({ access: 'invalid' })
    expect(await open('0203')).toMatchObject({ access: 'blocked' })
  })
})

// @vitest-environment node
import { createHash } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'

const blob = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), list: vi.fn() }))
vi.mock('@vercel/blob', () => ({ ...blob, BlobPreconditionFailedError: class extends Error {} }))

import dossier from '../../api/dossier'

const KEY = 'a'.repeat(64)
const headers = { 'x-access-code': '0203', 'x-dossier-key': KEY }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('APP_ACCESS_CODE', '0203')
  vi.stubEnv('DOSSIER_KEY_HASH', createHash('sha256').update(KEY).digest('hex'))
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test')
})

it('geeft bij een groot dossier een versie terug waarmee opslaan lukt', async () => {
  blob.get.mockResolvedValue({ statusCode: 200, stream: 'x', blob: { etag: 'W/"abc"' } })
  const response = await dossier.fetch(new Request('http://localhost/api/dossier', { headers }))
  expect(response.status).toBe(200)
  expect(decodeURIComponent(response.headers.get('x-dossier-version') ?? '')).toBe('"abc"')
})

it('slaat ook op als een browser nog een oude, zwakke versie heeft onthouden', async () => {
  blob.put.mockResolvedValue({ etag: '"def"' })
  const response = await dossier.fetch(
    new Request('http://localhost/api/dossier', {
      method: 'PUT',
      headers: { ...headers, 'x-dossier-version': encodeURIComponent('W/"abc"') },
      body: 'data',
    }),
  )
  expect(response.status).toBe(200)
  expect(blob.put.mock.calls[0][2]).toMatchObject({ ifMatch: '"abc"' })
})

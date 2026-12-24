import { expect, it } from 'vitest'
import { createDraftConnection } from '../models/connection'
import { decryptDossier, deriveKeys, encryptDossier } from './dossierCrypto'
import { diffDossier, mergeDossiers, sameDossier } from './mergeDossier'

const now = new Date('2026-12-24T12:00:00Z')
const item = (id: string, updatedAt: string, tenaamstelling = '') => ({
  ...createDraftConnection(),
  id,
  updatedAt,
  tenaamstelling,
})

it('houdt van elke aansluiting de laatste wijziging en verliest niets', () => {
  const local = { items: [item('a', '2026-12-02', 'nieuw'), item('b', '2026-12-01')], deleted: {} }
  const remote = { items: [item('a', '2026-12-01', 'oud'), item('c', '2026-12-01')], deleted: {} }
  for (const merged of [mergeDossiers(local, remote, now), mergeDossiers(remote, local, now)]) {
    expect(merged.items.map(({ id }) => id).sort()).toEqual(['a', 'b', 'c'])
    expect(merged.items.find(({ id }) => id === 'a')?.tenaamstelling).toBe('nieuw')
  }
})

it('wist ook op het andere apparaat, tenzij daar later iets gewijzigd is', () => {
  const remote = { items: [item('a', '2026-12-01'), item('b', '2026-12-05')], deleted: {} }
  const local = { items: [], deleted: { a: '2026-12-03', b: '2026-12-03' } }
  const merged = mergeDossiers(local, remote, now)
  expect(merged.items.map(({ id }) => id)).toEqual(['b'])
  expect(merged.deleted).toEqual({ a: '2026-12-03' })
  expect(diffDossier(remote, merged)).toEqual({ save: [], remove: ['a'] })
  expect(sameDossier(merged, mergeDossiers(merged, remote, now))).toBe(true)
})

it('versleutelt leesbaar terug en weigert een ander wachtwoord', async () => {
  const dossier = { items: [item('a', '2026-12-01', 'Bakkerij Jansen')], deleted: { x: '2026-12-01' } }
  const keys = await deriveKeys('Appel-boom 12')
  expect(await deriveKeys('appelboom12')).toEqual(keys)
  expect(keys.auth).not.toBe(keys.secret)
  const sealed = await encryptDossier(dossier, keys.secret)
  expect(new TextDecoder().decode(sealed)).not.toContain('Jansen')
  expect(await decryptDossier(sealed.buffer, keys.secret)).toEqual(dossier)
  const other = await deriveKeys('iets anders')
  await expect(decryptDossier(sealed.buffer, other.secret)).rejects.toThrow()
})

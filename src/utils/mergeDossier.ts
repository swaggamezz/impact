import type { ConnectionDraft } from '../models/connection'
import type { Tombstones } from '../services/storageService'

export type Dossier = { items: ConnectionDraft[]; deleted: Tombstones }

const TOMBSTONE_DAYS = 365
const changedAt = (item: ConnectionDraft) => item.updatedAt ?? item.createdAt ?? ''

/**
 * Voegt twee standen samen. Per aansluiting wint de laatste wijziging; wissen
 * telt ook als wijziging. Zo raakt er niets kwijt als twee mensen tegelijk werken.
 */
export const mergeDossiers = (local: Dossier, remote: Dossier, now = new Date()): Dossier => {
  const oldest = new Date(now.getTime() - TOMBSTONE_DAYS * 86_400_000).toISOString()
  const deleted: Tombstones = {}
  for (const [id, at] of [...Object.entries(local.deleted), ...Object.entries(remote.deleted)]) {
    if (at > oldest && at > (deleted[id] ?? '')) deleted[id] = at
  }
  const items = new Map<string, ConnectionDraft>()
  for (const item of [...remote.items, ...local.items]) {
    const other = items.get(item.id)
    if (!other || changedAt(item) > changedAt(other)) items.set(item.id, item)
  }
  for (const [id, item] of items) {
    if (!deleted[id]) continue
    if (deleted[id] >= changedAt(item)) items.delete(id)
    else delete deleted[id]
  }
  return { items: [...items.values()], deleted }
}

/** Wat er moet gebeuren om van `from` naar `to` te gaan. */
export const diffDossier = (from: Dossier, to: Dossier) => {
  const before = new Map(from.items.map((item) => [item.id, changedAt(item)]))
  const after = new Set(to.items.map((item) => item.id))
  return {
    save: to.items.filter((item) => before.get(item.id) !== changedAt(item)),
    remove: from.items.filter((item) => !after.has(item.id)).map((item) => item.id),
  }
}

export const sameDossier = (a: Dossier, b: Dossier) => {
  const { save, remove } = diffDossier(a, b)
  const ids = Object.keys(a.deleted)
  return (
    save.length === 0 &&
    remove.length === 0 &&
    ids.length === Object.keys(b.deleted).length &&
    ids.every((id) => a.deleted[id] === b.deleted[id])
  )
}

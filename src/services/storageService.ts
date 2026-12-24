import type { ConnectionDraft } from '../models/connection'
import {
  TELEMETRY_CODE_UNKNOWN,
  createDraftConnection,
} from '../models/connection'

export const demoMode =
  typeof sessionStorage !== 'undefined' &&
  sessionStorage.getItem('impact.demo') === '1'
const DB_NAME = 'impact-energy'
const DB_VERSION = 1
const STORE_CONNECTIONS = 'connections'
const FALLBACK_KEY = demoMode
  ? 'impact.demo.records'
  : 'impact-energy.connections'
const localStore = () => (demoMode ? sessionStorage : localStorage)

export type StorageMode = 'indexeddb' | 'localstorage'

const canUseIndexedDb = () =>
  !demoMode &&
  typeof indexedDB !== 'undefined' &&
  typeof indexedDB.open === 'function'

const TOMBSTONE_KEY = 'impact-energy.deleted'
export const STORAGE_EVENT = 'impact:dossier-gewijzigd'

/** Wat hier gewist is, met tijdstip. Nodig om het ook op andere apparaten te wissen. */
export type Tombstones = Record<string, string>
export const readTombstones = (): Tombstones => {
  try {
    return JSON.parse(localStorage.getItem(TOMBSTONE_KEY) ?? '{}') as Tombstones
  } catch {
    return {}
  }
}
const writeTombstones = (tombstones: Tombstones) => {
  try {
    localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(tombstones))
  } catch {
    // Zonder opslagruimte komt een gewiste aansluiting hooguit terug.
  }
}
const markDeleted = (ids: string[]) => {
  if (demoMode || ids.length === 0) return
  const now = new Date().toISOString()
  writeTombstones({ ...readTombstones(), ...Object.fromEntries(ids.map((id) => [id, now])) })
}
const announce = (source: 'user' | 'sync') => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STORAGE_EVENT, { detail: source }))
  }
}
const stamp = (connection: ConnectionDraft): ConnectionDraft => ({
  ...migrateConnection(connection),
  updatedAt: new Date().toISOString(),
})

const requestToPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const waitForTransaction = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () =>
      reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    tx.onerror = () =>
      reject(tx.error ?? new Error('IndexedDB transaction failed'))
  })

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_CONNECTIONS)) {
        db.createObjectStore(STORE_CONNECTIONS, { keyPath: 'id' })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const readLocalStorage = (): ConnectionDraft[] => {
  try {
    const raw = localStore().getItem(FALLBACK_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as ConnectionDraft[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const writeLocalStorage = (connections: ConnectionDraft[]) => {
  localStore().setItem(FALLBACK_KEY, JSON.stringify(connections))
}

const toStringValue = (value: unknown) =>
  typeof value === 'string'
    ? value
    : value === undefined || value === null
      ? undefined
      : String(value)

const normalizeLegacyTelemetryType = (value?: string) => {
  if (!value) return value
  const normalized = value.trim().toLowerCase()
  if (
    normalized === 'ja' ||
    normalized === 'nee' ||
    normalized === 'yes' ||
    normalized === 'no'
  ) {
    return 'Onbekend'
  }
  return value
}

const normalizeTelemetryCode = (value?: string) => {
  if (!value) return value
  const normalized = value.trim()
  if (!normalized) return undefined
  const normalizedLower = normalized.toLowerCase()
  if (
    normalizedLower === 'onbekend' ||
    normalizedLower === 'unknown' ||
    normalizedLower === 'nvt' ||
    normalizedLower === 'n.v.t.' ||
    normalizedLower === 'ja' ||
    normalizedLower === 'nee' ||
    normalizedLower === 'yes' ||
    normalizedLower === 'no'
  ) {
    return TELEMETRY_CODE_UNKNOWN
  }
  return normalized.toUpperCase().replace(/\s+/g, '')
}

const normalizeIban = (value?: string) => {
  if (!value) return value
  const normalized = value.replace(/\s+/g, '').toUpperCase()
  return normalized || undefined
}

const normalizeCompanyActive = (value?: string) => {
  if (!value) return undefined
  const normalized = value.trim().toLowerCase()
  if (['active', 'actief', 'ja', 'true', '1'].includes(normalized)) {
    return 'active'
  }
  if (
    [
      'inactive',
      'inactief',
      'nee',
      'false',
      '0',
      'closed',
      'gesloten',
    ].includes(normalized)
  ) {
    return 'inactive'
  }
  if (['unknown', 'onbekend', 'nvt', 'n.v.t.'].includes(normalized)) {
    return 'unknown'
  }
  return undefined
}

const migrateConnection = (raw: ConnectionDraft): ConnectionDraft => {
  const data = raw as Record<string, unknown>
  const next: ConnectionDraft = { ...(raw ?? {}) }

  const legacyTenaamstelling =
    toStringValue(data.tenaamstelling) ??
    toStringValue(data.connectionName) ??
    toStringValue(data.customerName)
  if (legacyTenaamstelling && !next.tenaamstelling) {
    next.tenaamstelling = legacyTenaamstelling
  }

  const legacyCompanyActive =
    normalizeCompanyActive(toStringValue(data.companyActive)) ??
    normalizeCompanyActive(toStringValue(data.active))
  if (legacyCompanyActive && !next.companyActive) {
    next.companyActive = legacyCompanyActive
  }

  const legacyAuthorizedRole =
    toStringValue(data.authorizedSignatoryRole) ??
    toStringValue(data.tekenbevoegdeRol) ??
    toStringValue(data.signatoryRole)
  if (legacyAuthorizedRole && !next.authorizedSignatoryRole) {
    next.authorizedSignatoryRole = legacyAuthorizedRole
  }

  const legacyContactEmail =
    toStringValue(data.contactEmail) ??
    toStringValue(data.email) ??
    toStringValue(data.contact_email)
  if (legacyContactEmail && !next.contactEmail) {
    next.contactEmail = legacyContactEmail
  }

  const legacyContactPhone =
    toStringValue(data.contactPhone) ??
    toStringValue(data.telefoon) ??
    toStringValue(data.phone)
  if (legacyContactPhone && !next.contactPhone) {
    next.contactPhone = legacyContactPhone
  }

  const legacyWebsite =
    toStringValue(data.website) ??
    toStringValue(data.web) ??
    toStringValue(data.url)
  if (legacyWebsite && !next.website) {
    next.website = legacyWebsite
  }

  const legacyInvoiceEmail =
    toStringValue(data.invoiceEmail) ??
    toStringValue(data.factuurEmail) ??
    toStringValue(data.billingEmail)
  if (legacyInvoiceEmail && !next.invoiceEmail) {
    next.invoiceEmail = legacyInvoiceEmail
  }

  const legacyVatNumber =
    toStringValue(data.vatNumber) ??
    toStringValue(data.btwNummer) ??
    toStringValue(data.vat)
  if (legacyVatNumber && !next.vatNumber) {
    next.vatNumber = legacyVatNumber
  }

  const legacyStreet =
    toStringValue(data.deliveryStreet) ?? toStringValue(data.street)
  const legacyHouseNumber =
    toStringValue(data.deliveryHouseNumber) ?? toStringValue(data.houseNumber)
  const legacyHouseAddition =
    toStringValue(data.deliveryHouseNumberAddition) ??
    toStringValue(data.houseNumberAddition)
  const legacyPostcode =
    toStringValue(data.deliveryPostcode) ?? toStringValue(data.postcode)
  const legacyCity =
    toStringValue(data.deliveryCity) ?? toStringValue(data.city)

  if (legacyStreet && !next.deliveryStreet) next.deliveryStreet = legacyStreet
  if (legacyHouseNumber && !next.deliveryHouseNumber) {
    next.deliveryHouseNumber = legacyHouseNumber
  }
  if (legacyHouseAddition && !next.deliveryHouseNumberAddition) {
    next.deliveryHouseNumberAddition = legacyHouseAddition
  }
  if (legacyPostcode && !next.deliveryPostcode) {
    next.deliveryPostcode = legacyPostcode
  }
  if (legacyCity && !next.deliveryCity) next.deliveryCity = legacyCity

  const invoiceSameRaw = data.invoiceSameAsDelivery
  if (typeof invoiceSameRaw === 'boolean') {
    next.invoiceSameAsDelivery = invoiceSameRaw
  } else if (next.invoiceSameAsDelivery === undefined) {
    const hasInvoiceAddress = [
      toStringValue(data.invoiceStreet),
      toStringValue(data.invoiceHouseNumber),
      toStringValue(data.invoicePostcode),
      toStringValue(data.invoiceCity),
    ].some((value) => value && value.trim())
    next.invoiceSameAsDelivery = !hasInvoiceAddress
  }

  if (!next.id) {
    const generated = createDraftConnection(next.source ?? 'MANUAL')
    next.id = generated.id
    next.createdAt = next.createdAt ?? generated.createdAt
    next.source = next.source ?? generated.source
  }

  const legacyTelemetryType =
    toStringValue(data.telemetryType) ?? toStringValue(data.telemetry)
  if (legacyTelemetryType && !next.telemetryType) {
    next.telemetryType = normalizeLegacyTelemetryType(legacyTelemetryType)
  }

  if (next.telemetryType) {
    next.telemetryType = normalizeLegacyTelemetryType(next.telemetryType)
  }

  const legacyTelemetryCode =
    toStringValue(data.telemetryCode) ??
    toStringValue(data.telemetry_code) ??
    toStringValue(data.telemetriecode) ??
    toStringValue(data.meetcode) ??
    toStringValue(data.telemetryCodeOrMeetcode)
  if (legacyTelemetryCode && !next.telemetryCode) {
    next.telemetryCode = normalizeTelemetryCode(legacyTelemetryCode)
  }

  if (!next.telemetryCode && next.telemetryType) {
    next.telemetryCode = TELEMETRY_CODE_UNKNOWN
  }
  next.telemetryCode =
    normalizeTelemetryCode(next.telemetryCode) ?? TELEMETRY_CODE_UNKNOWN

  const legacyIban =
    toStringValue(data.iban) ??
    toStringValue(data.IBAN) ??
    toStringValue(data.rekeningnummer) ??
    toStringValue(data.accountNumber)
  if (legacyIban && !next.iban) {
    next.iban = normalizeIban(legacyIban)
  }
  next.iban = normalizeIban(next.iban) ?? ''

  for (const key of ['telemetry', 'legalName', 'tradeName', 'rsin'])
    delete (next as Record<string, unknown>)[key]

  return next
}

const migrateConnections = (connections: ConnectionDraft[]) =>
  connections.map(migrateConnection)

const withStore = async <T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => Promise<T>,
) => {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE_CONNECTIONS, mode)
    const store = tx.objectStore(STORE_CONNECTIONS)
    const result = await action(store)
    await waitForTransaction(tx)
    return result
  } finally {
    db.close()
  }
}

export const getStorageMode = (): StorageMode =>
  canUseIndexedDb() ? 'indexeddb' : 'localstorage'

export const getAllConnections = async (): Promise<ConnectionDraft[]> => {
  if (!canUseIndexedDb()) {
    return migrateConnections(readLocalStorage())
  }

  try {
    const results = await withStore('readonly', (store) =>
      requestToPromise(store.getAll()),
    )
    return migrateConnections(results)
  } catch {
    return migrateConnections(readLocalStorage())
  }
}

export const getConnectionById = async (
  id: string,
): Promise<ConnectionDraft | undefined> => {
  if (!canUseIndexedDb()) {
    const existing = readLocalStorage().find((item) => item.id === id)
    return existing ? migrateConnection(existing) : undefined
  }

  try {
    const existing = await withStore('readonly', (store) =>
      requestToPromise(store.get(id)),
    )
    return existing ? migrateConnection(existing) : undefined
  } catch {
    const existing = readLocalStorage().find((item) => item.id === id)
    return existing ? migrateConnection(existing) : undefined
  }
}

export const saveConnection = async (connection: ConnectionDraft) => {
  await writeConnections([stamp(connection)])
  announce('user')
}

export const saveConnections = async (connections: ConnectionDraft[]) => {
  await writeConnections(connections.map(stamp))
  announce('user')
}

const writeConnections = async (normalized: ConnectionDraft[]) => {
  if (!canUseIndexedDb()) {
    const ids = new Set(normalized.map((item) => item.id))
    writeLocalStorage([
      ...readLocalStorage().filter((item) => !ids.has(item.id)),
      ...normalized,
    ])
    return
  }

  await withStore('readwrite', (store) =>
    Promise.all(normalized.map((item) => requestToPromise(store.put(item)))),
  )
}

const removeConnections = async (ids: string[]) => {
  if (!canUseIndexedDb()) {
    const removed = new Set(ids)
    writeLocalStorage(readLocalStorage().filter((item) => !removed.has(item.id)))
    return
  }

  await withStore('readwrite', (store) =>
    Promise.all(ids.map((id) => requestToPromise(store.delete(id)))),
  )
}

export const deleteConnection = async (id: string) => {
  await removeConnections([id])
  markDeleted([id])
  announce('user')
}

/** Neemt de samengevoegde stand van alle apparaten over, zonder tijdstempels te wijzigen. */
export const applySyncedDossier = async (
  save: ConnectionDraft[],
  remove: string[],
  tombstones: Tombstones,
  before: Tombstones,
) => {
  if (save.length > 0) await writeConnections(migrateConnections(save))
  if (remove.length > 0) await removeConnections(remove)
  // Wat tijdens het gelijk zetten is gewist, mag niet verdwijnen.
  const recent = Object.entries(readTombstones()).filter(([id, at]) => before[id] !== at)
  writeTombstones({ ...tombstones, ...Object.fromEntries(recent) })
  if (save.length > 0 || remove.length > 0) announce('sync')
}

export const clearAllConnections = async () => {
  const ids = (await getAllConnections()).map((item) => item.id)
  localStore().removeItem(FALLBACK_KEY)
  if (!canUseIndexedDb()) {
    markDeleted(ids)
    announce('user')
    return
  }

  try {
    await withStore('readwrite', (store) => requestToPromise(store.clear()))
    markDeleted(ids)
    announce('user')
  } catch {
    throw new Error('Wissen is niet gelukt.')
  }
}

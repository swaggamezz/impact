import {
  CONNECTION_PRODUCTS,
  MARKET_SEGMENTS,
  TELEMETRY_CODE_UNKNOWN,
  TELEMETRY_OPTIONS,
  createDraftConnection,
  type ConnectionDraft,
  type ConnectionSource,
} from '../models/connection'
import { findReliableEanCodes, hasValidEanChecksum } from '../utils/ean'
import { mergeByEan } from '../utils/mergeConnections'
import { normalizeDate, normalizeGridOperator, normalizePostcode, normalizeUsage } from '../utils/normalize'
import { ApiError, apiFetch, readResultStream, withRetry } from './apiClient'

const DETAIL_BATCH = 8
const DETAIL_CONCURRENCY = 3

export type UploadedPart = {
  fileId: string
  kind: 'pdf' | 'image'
  firstPage: number
  lastPage: number
}

export type AiInput = {
  parts?: UploadedPart[]
  text?: string
  /** Dezelfde tekst zonder opmaak, om waarden tegen te controleren. */
  plainText?: string
  /** Tekstlaag per pagina (pagina 1 = index 0); leeg voor gescande pagina's. */
  pageTexts?: string[]
  firstPage?: number
  lastPage?: number
}

export type AiOptions = {
  source: ConnectionSource
  fileName: string
  signal?: AbortSignal
  onProgress?: (fraction: number, message: string) => void
}

export type RawRecord = Record<string, unknown>
type InventoryItem = { eanCode: string; label: string; page: number }
type DetailItem = InventoryItem & { hint: string }

export const isRecord = (value: unknown): value is RawRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const digitsOf = (value: unknown) => str(value).replace(/\D/g, '')
export const compact = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')
export const records = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])
const pageOf = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0

export const requestExtraction = async (payload: unknown, signal?: AbortSignal) => {
  const data = await withRetry(
    async () =>
      readResultStream(
        await apiFetch('/api/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal,
        }),
      ),
    signal,
  )
  if (!isRecord(data)) {
    throw new ApiError('De AI gaf geen bruikbaar antwoord.', { status: 502 })
  }
  return data
}

export const uploadPart = async (blob: Blob, signal?: AbortSignal): Promise<string> =>
  withRetry(async () => {
    const response = await apiFetch('/api/files', {
      method: 'POST',
      headers: { 'Content-Type': blob.type },
      body: blob,
      signal,
    })
    const { fileId } = (await response.json()) as { fileId: string }
    return fileId
  }, signal)

/** Ruimt tijdelijke bestanden op. Mislukt dat, dan verlopen ze vanzelf. */
export const deleteParts = async (parts: UploadedPart[]) => {
  await Promise.allSettled(
    parts.map((part) =>
      apiFetch(`/api/files?id=${encodeURIComponent(part.fileId)}`, {
        method: 'DELETE',
        keepalive: true,
      }),
    ),
  )
}

export const CUSTOMER_FIELDS = [
  'tenaamstelling', 'legalForm', 'kvkNumber', 'vatNumber', 'iban',
  'authorizedSignatory', 'authorizedSignatoryRole', 'contactEmail', 'contactPhone', 'website',
  'invoiceEmail', 'invoiceStreet', 'invoiceHouseNumber', 'invoiceHouseNumberAddition',
  'invoicePostcode', 'invoiceCity', 'supplier',
] as const

export const DELIVERY_FIELDS = [
  'deliveryStreet', 'deliveryHouseNumber', 'deliveryHouseNumberAddition', 'deliveryPostcode',
  'deliveryCity',
] as const

const PLAIN_FIELDS = [
  ...DELIVERY_FIELDS, 'meterNumber', 'contractNumber', 'contractEnd', 'annualUsageNormal',
  'annualUsageLow', 'notes',
] as const

const pickEnum = <T extends string>(value: unknown, options: readonly T[]): T =>
  options.includes(value as T) ? (value as T) : ('Onbekend' as T)

const cleanSupplier = (value: string) => (/impact\s*energy/i.test(value) ? '' : value)

/** Zet een AI-resultaat om naar een aansluiting zoals de rest van de app die kent. */
export const toConnection = (
  raw: RawRecord,
  customer: RawRecord,
  options: Pick<AiOptions, 'source' | 'fileName'>,
): ConnectionDraft => {
  const fields: Record<string, string> = {}
  for (const field of CUSTOMER_FIELDS) fields[field] = str(customer[field])
  // Bij een andere naam horen ook niet automatisch het KvK-nummer en IBAN van de hoofdklant.
  const ownName = str(raw.tenaamstelling)
  const differentParty =
    ownName && fields.tenaamstelling && compact(ownName) !== compact(fields.tenaamstelling)
  if (differentParty) {
    for (const field of [
      'legalForm', 'kvkNumber', 'vatNumber', 'iban',
      'authorizedSignatory', 'authorizedSignatoryRole',
    ]) {
      fields[field] = ''
    }
  }
  for (const field of ['tenaamstelling', 'kvkNumber', 'iban', 'supplier']) {
    if (str(raw[field])) fields[field] = str(raw[field])
  }
  for (const field of PLAIN_FIELDS) fields[field] = str(raw[field])

  fields.kvkNumber = digitsOf(fields.kvkNumber)
  fields.iban = compact(fields.iban)
  fields.contractEnd = normalizeDate(fields.contractEnd)
  fields.annualUsageNormal = normalizeUsage(fields.annualUsageNormal)
  fields.annualUsageLow = normalizeUsage(fields.annualUsageLow)
  fields.supplier = cleanSupplier(fields.supplier)
  fields.deliveryPostcode = normalizePostcode(fields.deliveryPostcode)
  fields.invoicePostcode = normalizePostcode(fields.invoicePostcode)
  fields.gridOperator = normalizeGridOperator(str(raw.gridOperator))

  const connection: ConnectionDraft = {
    ...createDraftConnection(options.source),
    ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value)),
    eanCode: digitsOf(raw.eanCode),
    product: pickEnum(raw.product, CONNECTION_PRODUCTS),
    marketSegment: pickEnum(raw.marketSegment, MARKET_SEGMENTS),
    telemetryType: pickEnum(raw.telemetryType, TELEMETRY_OPTIONS),
    telemetryCode: str(raw.telemetryCode).toUpperCase() || TELEMETRY_CODE_UNKNOWN,
  }

  const hasInvoiceAddress = Boolean(connection.invoiceStreet || connection.invoicePostcode)
  const sameAddress =
    compact(connection.invoicePostcode ?? '') === compact(connection.deliveryPostcode ?? '') &&
    compact(connection.invoiceHouseNumber ?? '') === compact(connection.deliveryHouseNumber ?? '') &&
    compact(connection.invoiceHouseNumberAddition ?? '') ===
      compact(connection.deliveryHouseNumberAddition ?? '')
  connection.invoiceSameAsDelivery = !hasInvoiceAddress || sameAddress

  const uncertain = Array.isArray(raw.uncertainFields) ? raw.uncertainFields.map(str) : []
  if (Array.isArray(customer.uncertainFields)) uncertain.push(...customer.uncertainFields.map(str))
  connection.uncertainFields = [...new Set(uncertain)].filter(Boolean)
  const page = pageOf(raw.page)
  connection.origin = page ? `${options.fileName}, pagina ${page}` : options.fileName
  connection.evidence = str(raw.evidence) || undefined
  return connection
}

// Velden die letterlijk in het document moeten staan.
const VERIFIABLE_FIELDS = [
  'eanCode', 'kvkNumber', 'iban', 'meterNumber', 'deliveryPostcode', 'invoicePostcode',
] as const

/**
 * Vergelijkt cijfers en codes met de tekstlaag van de PDF. Wat er niet letterlijk
 * in staat, wordt gemarkeerd als onzeker.
 */
export const verifyAgainstText = (connection: ConnectionDraft, documentText: string) => {
  if (!documentText) return connection
  const uncertain = new Set(connection.uncertainFields ?? [])
  for (const field of VERIFIABLE_FIELDS) {
    const value = compact(String(connection[field] ?? ''))
    if (!value) continue
    if (documentText.includes(value)) {
      // Een EAN die letterlijk in de tekst staat en waarvan het controlecijfer klopt, is goed.
      if (field === 'eanCode' && hasValidEanChecksum(value)) uncertain.delete(field)
    } else {
      uncertain.add(field)
    }
  }
  return { ...connection, uncertainFields: [...uncertain] }
}

const runPool = async <T, R>(
  items: T[],
  limit: number,
  action: (item: T, index: number) => Promise<R>,
) => {
  const results: R[] = new Array(items.length)
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor
        cursor += 1
        results[index] = await action(items[index], index)
      }
    }),
  )
  return results
}

/**
 * Haalt alle aansluitingen uit één document.
 *
 * 1. De AI maakt een lijst van álle aansluitingen en werkt de eerste uit.
 * 2. De rest wordt in kleine groepen opgevraagd, zodat ook een document met
 *    honderd aansluitingen niet halverwege wordt afgekapt.
 * 3. EAN's worden gecontroleerd met het controlecijfer en de tekst van de PDF.
 *    Wat mist of niet klopt, wordt één keer opnieuw gelezen.
 */
export const extractWithAi = async (
  input: AiInput,
  options: AiOptions,
): Promise<{ connections: ConnectionDraft[]; warnings: string[] }> => {
  const { signal, onProgress } = options
  const warnings: string[] = []
  const document = { mode: 'document', parts: input.parts ?? [], text: input.text ?? '' }

  const firstPage = input.firstPage ?? 1
  const pageTexts = (input.pageTexts ?? []).slice(firstPage - 1, input.lastPage)
  const sourceText = input.plainText || input.text || pageTexts.join('\n')
  const fullyReadable = input.text ? true : pageTexts.length > 0 && pageTexts.every(Boolean)
  const comparableText = fullyReadable ? compact(sourceText) : ''

  onProgress?.(0, 'AI leest het document')
  const first = await requestExtraction(document, signal)
  const customer = isRecord(first.customer) ? first.customer : {}
  if (str(first.warning)) warnings.push(str(first.warning))

  let connections: ConnectionDraft[] = []
  const add = (rawConnections: RawRecord[]) => {
    const added = rawConnections
      .map((raw) => toConnection(raw, customer, options))
      .filter(
        (connection) =>
          connection.eanCode ||
          connection.meterNumber ||
          DELIVERY_FIELDS.some((field) => connection[field]),
      )
      .map((connection) => verifyAgainstText(connection, comparableText))
    connections = mergeByEan([...connections, ...added]).connections
    return added
  }
  add(records(first.connections))

  const inventory: InventoryItem[] = records(first.inventory).map((item) => ({
    eanCode: digitsOf(item.eanCode),
    label: str(item.label),
    page: pageOf(item.page),
  }))

  const fetchDetails = async (items: DetailItem[], message: string, from: number, to: number) => {
    const batches: DetailItem[][] = []
    for (let index = 0; index < items.length; index += DETAIL_BATCH) {
      batches.push(items.slice(index, index + DETAIL_BATCH))
    }
    let done = 0
    const responses = await runPool(batches, DETAIL_CONCURRENCY, async (batch) => {
      const response = await requestExtraction({ ...document, items: batch }, signal)
      done += 1
      onProgress?.(from + ((to - from) * done) / batches.length, message)
      return response
    })
    return responses.flatMap((response) => records(response.connections))
  }

  // Stap 2: de aansluitingen die nog niet zijn uitgewerkt. Aansluitingen zonder
  // EAN herkennen we op volgorde: de AI werkt de lijst van boven naar beneden af.
  const knownEans = () => new Set(connections.map((item) => item.eanCode).filter(Boolean))
  const known = knownEans()
  const seen = new Set<string>()
  let withoutEanToSkip = records(first.connections).filter((raw) => !digitsOf(raw.eanCode)).length
  const remaining: DetailItem[] = []
  for (const item of inventory) {
    if (item.eanCode) {
      if (known.has(item.eanCode) || seen.has(item.eanCode)) continue
      seen.add(item.eanCode)
    } else if (withoutEanToSkip > 0) {
      withoutEanToSkip -= 1
      continue
    }
    remaining.push({ ...item, hint: '' })
  }
  if (remaining.length > 0) {
    const total = connections.length + remaining.length
    onProgress?.(0.4, `${total} aansluitingen gevonden, gegevens ophalen`)
    add(await fetchDetails(remaining, `${total} aansluitingen gevonden, gegevens ophalen`, 0.4, 0.85))
  }

  // Stap 3: wat mist er, en welke EAN's kunnen niet kloppen?
  const afterDetails = knownEans()
  const missing: DetailItem[] = [
    ...remaining
      .filter((item) => item.eanCode && !afterDetails.has(item.eanCode))
      .map((item) => ({ ...item, hint: 'deze ontbrak in je vorige antwoord' })),
    ...findReliableEanCodes(sourceText)
      .filter((ean) => !afterDetails.has(ean) && !seen.has(ean))
      .map((ean) => ({
        eanCode: ean,
        label: '',
        page: pageTexts.findIndex((text) => text && findReliableEanCodes(text).includes(ean)) + firstPage || 0,
        hint: 'dit nummer staat in de tekst maar ontbrak in je antwoord. Sla over als het geen aansluiting van de klant is',
      })),
  ]
  const isSuspect = (connection: ConnectionDraft) => {
    const ean = connection.eanCode ?? ''
    if (!ean) return false
    if (!hasValidEanChecksum(ean)) return !comparableText || !comparableText.includes(ean)
    return Boolean(comparableText) && !comparableText.includes(ean)
  }
  const suspects = connections.filter(isSuspect)
  const recheckItem = (connection: ConnectionDraft): DetailItem => ({
    eanCode: connection.eanCode ?? '',
    label: [connection.deliveryStreet, connection.deliveryHouseNumber, connection.meterNumber]
      .filter(Boolean)
      .join(' '),
    page: pageOf(Number(connection.origin?.match(/pagina (\d+)$/)?.[1])),
    hint: 'deze EAN is waarschijnlijk verkeerd gelezen (lengte, controlecijfer of tekst klopt niet). Lees hem opnieuw, cijfer voor cijfer',
  })

  if (missing.length > 0) {
    onProgress?.(0.88, 'Ontbrekende aansluitingen nakijken')
    add(await fetchDetails(missing, 'Ontbrekende aansluitingen nakijken', 0.88, 0.92))
  }
  if (suspects.length > 0) {
    onProgress?.(0.93, 'Onduidelijke EAN-codes opnieuw lezen')
    // Eén per verzoek: zo weten we zeker welk antwoord bij welke aansluiting hoort.
    const corrections = await runPool(suspects.slice(0, 24), DETAIL_CONCURRENCY, async (suspect) => {
      const response = await requestExtraction({ ...document, items: [recheckItem(suspect)] }, signal)
      const answers = records(response.connections)
      return answers.length === 1 ? digitsOf(answers[0].eanCode) : ''
    })
    const correctedById = new Map(suspects.map((item, index) => [item.id, corrections[index]]))
    connections = connections.map((connection) => {
      const corrected = correctedById.get(connection.id)
      if (!corrected || !hasValidEanChecksum(corrected)) return connection
      if (comparableText && !comparableText.includes(corrected)) return connection
      return {
        ...connection,
        eanCode: corrected,
        evidence: undefined,
        // Bij een scan blijft de EAN gemarkeerd: daar is geen tekst om mee te vergelijken.
        uncertainFields: comparableText
          ? connection.uncertainFields?.filter((field) => field !== 'eanCode')
          : [...new Set([...(connection.uncertainFields ?? []), 'eanCode'])],
      }
    })
    connections = mergeByEan(connections).connections
  }

  // Wat nu nog mist, melden we. We maken er nooit zelf een aansluiting van.
  const finalEans = knownEans()
  const stillMissing = [...new Set(missing.map((item) => item.eanCode))].filter(
    (ean) => !finalEans.has(ean),
  )
  if (stillMissing.length > 0) {
    warnings.push(
      `Controleer of deze EAN-codes ook een aansluiting zijn: ${stillMissing.slice(0, 10).join(', ')}${
        stillMissing.length > 10 ? ` en ${stillMissing.length - 10} meer` : ''
      }.`,
    )
  }
  connections = connections.map((connection) =>
    connection.eanCode && isSuspect(connection)
      ? {
          ...connection,
          uncertainFields: [...new Set([...(connection.uncertainFields ?? []), 'eanCode'])],
        }
      : connection,
  )
  onProgress?.(1, 'Klaar')
  return { connections, warnings }
}

/** Laat de AI spreadsheetkolommen koppelen. Geeft per kolomindex een veldnaam. */
export const mapColumnsWithAi = async (
  columns: Array<{ header: string; samples: string[] }>,
  signal?: AbortSignal,
): Promise<Map<number, string>> => {
  const data = await requestExtraction({ mode: 'columns', columns }, signal)
  const mapping = new Map<number, string>()
  const used = new Set<string>()
  for (const column of records(data.columns)) {
    const field = str(column.field)
    const index = column.index
    if (typeof index !== 'number' || !columns[index]) continue
    if (!field || field === 'geen' || used.has(field)) continue
    used.add(field)
    mapping.set(index, field)
  }
  return mapping
}

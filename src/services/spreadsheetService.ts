import * as XLSX from 'xlsx'
import Papa from 'papaparse'
import {
  createDraftConnection,
  type Connection,
  type ConnectionDraft,
} from '../models/connection'
import { normalizeDate, normalizeGridOperator, normalizePostcode, normalizeUsage } from '../utils/normalize'
import { readOwnHeaders } from '../utils/exportColumns'
import { mapColumnsWithAi } from './aiExtraction'
import { isAbortError } from './apiClient'
import {
  findPostcodeAndCity,
  matchLabelToField,
  normalizeEAN,
  normalizeIban,
  normalizeMarketSegment,
  normalizeProduct,
  normalizeTelemetry,
  normalizeTelemetryCode,
  parseAddress,
} from './extractorService'
import { DocumentError } from './documentError'

type Field = keyof Connection
type Cell = { text: string; lossy: boolean }
type Sheet = { name: string; rows: Cell[][] }

export type SpreadsheetResult = { connections: ConnectionDraft[]; warnings: string[] }

const HEADER_SEARCH_ROWS = 30
const EMPTY_CELL: Cell = { text: '', lossy: false }

const readWorkbook = (data: ArrayBuffer): Sheet[] => {
  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(data, { type: 'array', cellDates: false })
  } catch {
    throw new DocumentError('Dit Excel-bestand is beschadigd of beveiligd met een wachtwoord.')
  }
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name]
    const reference = sheet?.['!ref']
    if (!reference) return { name, rows: [] }
    const range = XLSX.utils.decode_range(reference)
    const rows: Cell[][] = []
    for (let r = range.s.r; r <= range.e.r; r += 1) {
      const row: Cell[] = []
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined
        if (!cell || cell.v === undefined || cell.v === null || cell.t === 'e') {
          row.push(EMPTY_CELL)
        } else if (cell.t === 'n' && typeof cell.v === 'number') {
          // Excel bewaart maar 15 cijfers van een getal. Een EAN (18) is dan stuk.
          const lossy = Math.abs(cell.v) >= 1e15
          const text = Number.isInteger(cell.v)
            ? cell.v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 })
            : String(cell.v).replace('.', ',')
          row.push({ text, lossy })
        } else {
          row.push({ text: String(cell.v).trim(), lossy: false })
        }
      }
      rows.push(row)
    }
    // Samengevoegde cellen: de waarde geldt voor elke rij die eronder valt.
    for (const merge of sheet['!merges'] ?? []) {
      if (merge.e.r === merge.s.r) continue
      const column = merge.s.c - range.s.c
      const value = rows[merge.s.r - range.s.r]?.[column]
      if (!value?.text) continue
      for (let r = merge.s.r + 1; r <= merge.e.r; r += 1) {
        const target = rows[r - range.s.r]
        if (target) target[column] = value
      }
    }
    return { name, rows }
  })
}

/** Nederlandse Excel-exports zijn vaak Windows-1252 in plaats van UTF-8. */
const decodeText = (data: ArrayBuffer) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}

const readCsv = (data: ArrayBuffer): Sheet[] => {
  const text = decodeText(data).replace(/^sep=.\r?\n/i, '')
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true })
  return [
    {
      name: 'CSV',
      rows: parsed.data.map((row) =>
        row.map((value) => {
          // ="8716..." is een bekende truc om EAN's als tekst te bewaren.
          const cell = String(value ?? '').trim().replace(/^="(.*)"$/, '$1').replace(/^'(?=[=+@-])/, '')
          return { text: cell, lossy: /^\d([.,]\d+)?e\+?\d{2}$/i.test(cell) }
        }),
      ),
    },
  ]
}

const findHeaderRow = (rows: Cell[][]) => {
  let best = { index: -1, score: 0 }
  for (let index = 0; index < Math.min(rows.length, HEADER_SEARCH_ROWS); index += 1) {
    const fields = new Set(
      rows[index]
        .filter((cell) => cell.text && cell.text.length < 60 && !/\d{4,}/.test(cell.text))
        .map((cell) => matchLabelToField(cell.text))
        .filter(Boolean),
    )
    if (fields.size > best.score) best = { index, score: fields.size }
  }
  if (best.score >= 2) return best.index
  // Onbekende koppen: neem de eerste rij met minstens twee gevulde cellen.
  return rows.findIndex((row) => row.filter((cell) => cell.text).length >= 2)
}

const normalizeCell = (field: Field, value: string): string | boolean => {
  switch (field) {
    case 'eanCode':
      return normalizeEAN(value)
    case 'deliveryPostcode':
    case 'invoicePostcode':
      return normalizePostcode(value)
    case 'kvkNumber': {
      const digits = value.replace(/\D/g, '')
      // Excel gooit voorloopnullen weg: 01234567 wordt 1234567.
      return digits.length === 7 ? `0${digits}` : digits
    }
    case 'product':
      return normalizeProduct(value) ?? 'Onbekend'
    case 'marketSegment':
      return normalizeMarketSegment(value) ?? 'Onbekend'
    case 'telemetryType':
      return normalizeTelemetry(value)
    case 'telemetryCode':
      return normalizeTelemetryCode(value)
    case 'iban':
      return normalizeIban(value)
    case 'contractEnd':
      return normalizeDate(value)
    case 'annualUsageNormal':
    case 'annualUsageLow':
      return normalizeUsage(value)
    case 'gridOperator':
      return normalizeGridOperator(value)
    case 'companyActive':
      if (/^(active|actief|ja|yes|true|1)$/i.test(value)) return 'active'
      if (/^(inactive|inactief|niet actief|nee|no|false|0|gesloten)$/i.test(value)) return 'inactive'
      return 'unknown'
    case 'invoiceSameAsDelivery':
      if (/^(ja|yes|true|1)$/i.test(value)) return true
      if (/^(nee|no|false|0)$/i.test(value)) return false
      return ''
    default:
      return value
  }
}

const applyAddress = (draft: ConnectionDraft, prefix: 'delivery' | 'invoice', value: string) => {
  const target = draft as unknown as Record<string, unknown>
  const address = parseAddress(value)
  const location = findPostcodeAndCity(value.replace(/,/g, '\n'), false)
  const known = target[`${prefix}HouseNumber`]
  if (address && known && known !== address.houseNumber) {
    // Het nummer staat in een eigen kolom, dus hier hoort het bij de naam: "Plein 1944".
    target[`${prefix}Street`] = value.split(',')[0].trim()
    return
  }
  target[`${prefix}Street`] = address?.street ?? value.split(',')[0].trim()
  if (address) {
    target[`${prefix}HouseNumber`] ??= address.houseNumber
    if (address.houseNumberAddition) target[`${prefix}HouseNumberAddition`] ??= address.houseNumberAddition
  }
  if (location) {
    target[`${prefix}Postcode`] ??= location.postcode
    target[`${prefix}City`] ??= location.city
  }
}

const rowToConnection = (
  row: Cell[],
  mapping: Map<number, Field>,
  origin: string,
): { connection: ConnectionDraft; lossyEan: boolean } | null => {
  const draft = createDraftConnection('EXCEL')
  const target = draft as unknown as Record<string, unknown>
  let lossyEan = false
  let hasContent = false
  // Losse kolommen eerst, zodat een volledig adres alleen aanvult.
  const entries = [...mapping].sort(
    ([, a], [, b]) => Number(/Street$/.test(a)) - Number(/Street$/.test(b)),
  )
  for (const [index, field] of entries) {
    const cell = row[index]
    if (!cell?.text) continue
    if (field === 'eanCode' && cell.lossy) {
      lossyEan = true
      hasContent = true
      continue
    }
    if (field === 'deliveryStreet' || field === 'invoiceStreet') {
      applyAddress(draft, field === 'deliveryStreet' ? 'delivery' : 'invoice', cell.text)
      hasContent = true
      continue
    }
    if (field === 'deliveryPostcode' || field === 'invoicePostcode') {
      // "1234 AB Utrecht" in één kolom.
      const location = findPostcodeAndCity(cell.text, false)
      if (location) {
        target[field] = location.postcode
        target[field.replace('Postcode', 'City')] ??= location.city
        hasContent = true
        continue
      }
    }
    const value = normalizeCell(field, cell.text)
    if (value === '') continue
    target[field] = value
    hasContent = true
  }
  if (!hasContent) return null
  // Totaalregels en tussenkopjes zijn geen aansluiting.
  if (!draft.eanCode && !lossyEan && !draft.meterNumber && !draft.deliveryStreet && !draft.deliveryPostcode) {
    return null
  }
  const { invoiceStreet, invoiceHouseNumber, invoicePostcode } = draft
  if (
    draft.invoiceSameAsDelivery === true &&
    invoiceStreet === draft.deliveryStreet &&
    invoiceHouseNumber === draft.deliveryHouseNumber &&
    invoicePostcode === draft.deliveryPostcode
  ) {
    for (const key of ['Street', 'HouseNumber', 'HouseNumberAddition', 'Postcode', 'City'] as const) {
      delete draft[`invoice${key}`]
    }
  } else if (invoiceStreet || invoicePostcode) {
    draft.invoiceSameAsDelivery = false
  }
  draft.origin = origin
  return { connection: draft, lossyEan }
}

const mapByRules = (headers: Cell[]) => {
  const mapping = new Map<number, Field>()
  const used = new Set<Field>()
  headers.forEach((header, index) => {
    const field = header.text ? matchLabelToField(header.text) : null
    if (!field || used.has(field)) return
    used.add(field)
    mapping.set(index, field)
  })
  return mapping
}

export const extractFromSpreadsheet = async (
  file: File,
  options: { useAi: boolean; signal?: AbortSignal },
): Promise<SpreadsheetResult> => {
  const data = await file.arrayBuffer()
  const isCsv = /\.csv$/i.test(file.name) || file.type.includes('csv')
  const sheets = isCsv ? readCsv(data) : readWorkbook(data)
  const warnings: string[] = []
  const connections: ConnectionDraft[] = []

  for (const sheet of sheets) {
    const headerIndex = findHeaderRow(sheet.rows)
    if (headerIndex < 0) continue
    const headers = sheet.rows[headerIndex]
    const dataRows = sheet.rows.slice(headerIndex + 1)
    if (dataRows.length === 0) continue

    const own = readOwnHeaders(headers.map((header) => header.text)) as Map<number, Field> | null
    let mapping = own ?? mapByRules(headers)
    const isUsedColumn = (index: number) => dataRows.some((row) => row[index]?.text)
    const unmapped = () =>
      headers
        .map((header, index) => ({ header: header.text, index }))
        .filter(({ header, index }) => header && !mapping.has(index) && isUsedColumn(index))

    // De AI krijgt alleen de koppen en vijf voorbeeldrijen. De rijen zelf worden
    // exact overgenomen, dus daar kan niets verkeerd gelezen worden.
    const mappedFields = new Set(mapping.values())
    if (!own && options.useAi && (unmapped().length > 0 || !mappedFields.has('eanCode'))) {
      try {
        const samples = dataRows.filter((row) => row.some((cell) => cell.text)).slice(0, 5)
        const suggested = await mapColumnsWithAi(
          headers.map((header, index) => ({
            header: header.text,
            samples: samples.map((row) => row[index]?.text ?? ''),
          })),
          options.signal,
        )
        if (suggested.size > 0) {
          const combined = new Map(suggested as Map<number, Field>)
          const used = new Set(combined.values())
          for (const [index, field] of mapping) {
            if (!combined.has(index) && !used.has(field)) combined.set(index, field)
          }
          mapping = combined
        }
      } catch (error) {
        if (isAbortError(error)) throw error
        warnings.push('AI kon de kolommen niet nakijken; alleen bekende kolomnamen zijn gebruikt.')
      }
    }

    const sheetLabel = sheets.length > 1 ? ` (tabblad ${sheet.name})` : ''
    let lossyCount = 0
    let sheetCount = 0
    dataRows.forEach((row, index) => {
      const result = rowToConnection(
        row,
        mapping,
        `${file.name}${sheetLabel}, rij ${headerIndex + index + 2}`,
      )
      if (!result) return
      if (result.lossyEan) lossyCount += 1
      sheetCount += 1
      connections.push(result.connection)
    })
    if (lossyCount > 0) {
      warnings.push(
        `${lossyCount} EAN-code${lossyCount === 1 ? '' : 's'}${sheetLabel} ${lossyCount === 1 ? 'staat' : 'staan'} als getal in het bestand. Daardoor zijn de laatste cijfers kwijt. Maak de kolom in Excel op als tekst en vul de EAN's opnieuw in.`,
      )
    }
    const ignored = unmapped().map(({ header }) => header)
    if (!own && sheetCount > 0 && ignored.length > 0) {
      warnings.push(`Kolommen niet gebruikt${sheetLabel}: ${ignored.join(', ')}.`)
    }
  }
  return { connections, warnings }
}

import { unitFor } from '../utils/energy'
import { jsPDF } from 'jspdf'
import * as XLSX from 'xlsx'
import type { ConnectionDraft } from '../models/connection'
import {
  validateConnection,
  validateConnectionWarnings,
} from '../utils/validation'

const EXPORT_COLUMNS: Array<{ key: string; label: string }> = [
  { key: 'tenaamstelling', label: 'Tenaamstelling' },
  { key: 'kvkNumber', label: 'KvK' },
  { key: 'legalForm', label: 'Rechtsvorm' },
  { key: 'companyActive', label: 'Status bedrijf' },
  { key: 'authorizedSignatory', label: 'Tekenbevoegde' },
  { key: 'authorizedSignatoryRole', label: 'Rol tekenbevoegde' },
  { key: 'iban', label: 'IBAN' },
  { key: 'invoiceEmail', label: 'Factuur e-mail' },
  { key: 'vatNumber', label: 'BTW-nummer' },
  { key: 'contactEmail', label: 'Contact e-mail' },
  { key: 'contactPhone', label: 'Contact telefoon' },
  { key: 'website', label: 'Website' },
  { key: 'eanCode', label: 'EAN code' },
  { key: 'product', label: 'Product' },
  { key: 'gridOperator', label: 'Netbeheerder' },
  { key: 'telemetryCode', label: 'Telemetriecode' },
  { key: 'telemetryType', label: 'Telemetrie type' },
  { key: 'marketSegment', label: 'Segment' },
  { key: 'meterNumber', label: 'Meternummer' },
  { key: 'deliveryPostcode', label: 'Postcode levering' },
  { key: 'deliveryHouseNumber', label: 'Huisnummer levering' },
  { key: 'deliveryHouseNumberAddition', label: 'Toevoeging levering' },
  { key: 'deliveryStreet', label: 'Straat levering' },
  { key: 'deliveryCity', label: 'Plaats levering' },
  { key: 'invoiceSameAsDelivery', label: 'Factuuradres = levering' },
  { key: 'invoicePostcode', label: 'Postcode factuur' },
  { key: 'invoiceHouseNumber', label: 'Huisnummer factuur' },
  { key: 'invoiceHouseNumberAddition', label: 'Toevoeging factuur' },
  { key: 'invoiceStreet', label: 'Straat factuur' },
  { key: 'invoiceCity', label: 'Plaats factuur' },
  { key: 'supplier', label: 'Leverancier' },
  { key: 'department', label: 'Afdeling' },
  { key: 'contractNumber', label: 'Contractnummer' },
  { key: 'contractEnd', label: 'Einddatum contract' },
  { key: 'unit', label: 'Eenheid verbruik' },
  { key: 'annualUsageNormal', label: 'Jaarverbruik normaal of enkel' },
  { key: 'annualUsageLow', label: 'Jaarverbruik laag' },
  { key: 'status', label: 'Status' },
  { key: 'addressWarning', label: 'Adreswaarschuwing' },
  { key: 'notes', label: 'Notities' },
  { key: 'createdAt', label: 'Aangemaakt' },
  { key: 'source', label: 'Bron' },
  { key: 'sourceFile', label: 'Bestandsnaam' },
  { key: 'uploadedAt', label: 'Geüpload' },
  { key: 'warnings', label: 'Aandachtspunten' },
]

const normalizeValue = (value: unknown) => {
  if (value === null || value === undefined) return ''
  return String(value)
}

const COMPANY_ACTIVE_LABELS: Record<string, string> = {
  active: 'Actief',
  inactive: 'Niet actief',
  unknown: 'Onbekend',
}

const isInvoiceSameAsDelivery = (connection: ConnectionDraft) =>
  connection.invoiceSameAsDelivery !== false

const formatAddress = (
  street?: string,
  houseNumber?: string,
  houseNumberAddition?: string,
  postcode?: string,
  city?: string,
) => {
  const line1 = [street, houseNumber, houseNumberAddition]
    .filter((part) => (part ?? '').toString().trim() !== '')
    .join(' ')
  const line2 = [postcode, city]
    .filter((part) => (part ?? '').toString().trim() !== '')
    .join(' ')

  if (!line1 && !line2) return '-'
  if (!line2) return line1
  if (!line1) return line2
  return `${line1}, ${line2}`
}

const getExportValue = (connection: ConnectionDraft, key: string) => {
  const invoiceSame = isInvoiceSameAsDelivery(connection)

  switch (key) {
    case 'unit':
      return unitFor(connection)
    case 'warnings':
      return Object.values(validateConnectionWarnings(connection)).join(' | ')
    case 'companyActive': {
      const raw = connection.companyActive
      if (!raw) return ''
      return COMPANY_ACTIVE_LABELS[raw] ?? raw
    }
    case 'invoiceSameAsDelivery':
      return invoiceSame ? 'Ja' : 'Nee'
    case 'invoiceStreet':
      return invoiceSame ? connection.deliveryStreet : connection.invoiceStreet
    case 'invoiceHouseNumber':
      return invoiceSame
        ? connection.deliveryHouseNumber
        : connection.invoiceHouseNumber
    case 'invoiceHouseNumberAddition':
      return invoiceSame
        ? connection.deliveryHouseNumberAddition
        : connection.invoiceHouseNumberAddition
    case 'invoicePostcode':
      return invoiceSame
        ? connection.deliveryPostcode
        : connection.invoicePostcode
    case 'invoiceCity':
      return invoiceSame ? connection.deliveryCity : connection.invoiceCity
    default:
      return (connection as Record<string, unknown>)[key]
  }
}

const buildRows = (connections: ConnectionDraft[]) =>
  connections.map((connection) =>
    EXPORT_COLUMNS.map((column) =>
      normalizeValue(getExportValue(connection, column.key)),
    ),
  )

const escapeCsvValue = (value: string, delimiter: string) => {
  if (/^[=+@-]/.test(value)) value = "'" + value
  if (value.includes('"')) {
    value = value.replace(/"/g, '""')
  }
  if (
    value.includes('"') ||
    value.includes(delimiter) ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value}"`
  }
  return value
}

export const buildCsv = (connections: ConnectionDraft[], delimiter = ';') => {
  const headerRow = EXPORT_COLUMNS.map((column) => column.label)
  const dataRows = buildRows(connections)
  const rows = [headerRow, ...dataRows].map((row) =>
    row.map((value) => escapeCsvValue(value, delimiter)).join(delimiter),
  )
  return rows.join('\n')
}

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
}

export const createCsvBlob = (connections: ConnectionDraft[]) => {
  const csv = buildCsv(connections)
  return new Blob([csv], { type: 'text/csv;charset=utf-8;' })
}

export const exportToCsv = (connections: ConnectionDraft[]) => {
  const blob = createCsvBlob(connections)
  downloadBlob(blob, 'impact-energy-aansluitingen.csv')
}

export const createXlsxBlob = (connections: ConnectionDraft[]) => {
  const data = [
    EXPORT_COLUMNS.map((column) => column.label),
    ...buildRows(connections),
  ]
  const worksheet = XLSX.utils.aoa_to_sheet(data)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Aansluitingen')
  const out = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

export const exportToXlsx = (connections: ConnectionDraft[]) => {
  const blob = createXlsxBlob(connections)
  downloadBlob(blob, 'impact-energy-aansluitingen.xlsx')
}

const buildPdfDocument = (connections: ConnectionDraft[]) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 32
  const headerHeight = 78
  const labelWidth = 180
  const valueWidth = pageWidth - margin * 2 - labelWidth - 12
  const lineHeight = 14

  const exportTimestamp = new Date().toLocaleString('nl-NL')
  const incompleteCount = connections.filter(
    (connection) => Object.keys(validateConnection(connection)).length > 0,
  ).length

  const drawDocumentHeader = () => {
    doc.setFillColor(15, 23, 42)
    doc.rect(0, 0, pageWidth, 46, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.text('Impact Energy', margin, 28)
    doc.setFont('helvetica', 'normal')
    doc.text('Intake export aansluitingen', margin + 96, 28)
    doc.setTextColor(15, 23, 42)
    doc.setFontSize(9)
    doc.text(`Aangemaakt: ${exportTimestamp}`, margin, 58)
    doc.text(
      `Totaal: ${connections.length}  |  Incompleet: ${incompleteCount}`,
      margin,
      70,
    )
  }

  drawDocumentHeader()
  let cursorY = margin + headerHeight

  const ensurePageSpace = (neededHeight: number) => {
    if (cursorY + neededHeight <= pageHeight - margin) return
    doc.addPage()
    drawDocumentHeader()
    cursorY = margin + headerHeight
  }

  const drawField = (label: string, rawValue: string) => {
    const value = rawValue.trim() ? rawValue : '-'
    const wrapped = doc.splitTextToSize(value, valueWidth) as string[]
    for (const [i, line] of wrapped.entries()) {
      ensurePageSpace(lineHeight)
      doc.setFontSize(10)
      if (!i) {
        doc.setFont('helvetica', 'bold')
        doc.text(label, margin + 8, cursorY)
      }
      doc.setFont('helvetica', 'normal')
      doc.text(line, margin + labelWidth, cursorY)
      cursorY += lineHeight
    }
    cursorY += 2
  }

  for (let index = 0; index < connections.length; index += 1) {
    const connection = connections[index]
    const invoiceSame = isInvoiceSameAsDelivery(connection)
    const deliveryAddress = formatAddress(
      connection.deliveryStreet,
      connection.deliveryHouseNumber,
      connection.deliveryHouseNumberAddition,
      connection.deliveryPostcode,
      connection.deliveryCity,
    )
    const invoiceAddress = invoiceSame
      ? 'Gelijk aan leveringsadres'
      : formatAddress(
          connection.invoiceStreet,
          connection.invoiceHouseNumber,
          connection.invoiceHouseNumberAddition,
          connection.invoicePostcode,
          connection.invoiceCity,
        )

    const fields: Array<[string, string]> = [
      ['Tenaamstelling', normalizeValue(connection.tenaamstelling)],
      ['Rechtsvorm', normalizeValue(connection.legalForm)],
      [
        'Status bedrijf',
        normalizeValue(getExportValue(connection, 'companyActive')),
      ],
      ['KvK', normalizeValue(connection.kvkNumber)],
      ['Tekenbevoegde', normalizeValue(connection.authorizedSignatory)],
      ['Rol tekenbevoegde', normalizeValue(connection.authorizedSignatoryRole)],
      ['IBAN', normalizeValue(connection.iban)],
      ['Factuur e-mail', normalizeValue(connection.invoiceEmail)],
      ['BTW-nummer', normalizeValue(connection.vatNumber)],
      ['Contact e-mail', normalizeValue(connection.contactEmail)],
      ['Contact telefoon', normalizeValue(connection.contactPhone)],
      ['Website', normalizeValue(connection.website)],
      ['EAN', normalizeValue(connection.eanCode)],
      ['Product', normalizeValue(connection.product)],
      ['Marktsegment', normalizeValue(connection.marketSegment)],
      ['Telemetriecode / Meetcode', normalizeValue(connection.telemetryCode)],
      ['Telemetrie type', normalizeValue(connection.telemetryType)],
      ['Netbeheerder', normalizeValue(connection.gridOperator)],
      ['Leverancier', normalizeValue(connection.supplier)],
      ['Meternummer', normalizeValue(connection.meterNumber)],
      ['Leveringsadres', deliveryAddress],
      ['Factuuradres', invoiceAddress],
      ['Afdeling', normalizeValue(connection.department)],
      ['Contractnummer', normalizeValue(connection.contractNumber)],
      ['Einddatum contract', normalizeValue(connection.contractEnd)],
      [
        'Jaarverbruik normaal',
        [
          connection.annualUsageNormal,
          connection.annualUsageNormal && unitFor(connection),
        ]
          .filter(Boolean)
          .join(' '),
      ],
      [
        'Jaarverbruik laag',
        [
          connection.annualUsageLow,
          connection.annualUsageLow && unitFor(connection),
        ]
          .filter(Boolean)
          .join(' '),
      ],
      ['Status', normalizeValue(connection.status)],
      ['Bestandsnaam', normalizeValue(connection.sourceFile)],
      ['Geüpload', normalizeValue(connection.uploadedAt)],
      [
        'Aandachtspunten',
        normalizeValue(getExportValue(connection, 'warnings')),
      ],
      ['Notities', normalizeValue(connection.notes)],
      ['Bron', normalizeValue(connection.source)],
      ['Aangemaakt', normalizeValue(connection.createdAt)],
    ]

    if (index > 0) {
      doc.addPage()
      drawDocumentHeader()
      cursorY = margin + headerHeight
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.text(
      'Aansluiting ' +
        (index + 1) +
        '   /   ' +
        (Object.keys(validateConnection(connection)).length
          ? 'Incompleet'
          : 'Compleet'),
      margin,
      cursorY,
    )
    cursorY += 28
    const headings: Record<string, string> = {
      Tenaamstelling: 'Bedrijf en facturatie',
      EAN: 'Energiegegevens',
      Leveringsadres: 'Adressen',
      Bestandsnaam: 'Herkomst en controle',
    }
    for (const [label, value] of fields) {
      if (headings[label]) {
        ensurePageSpace(43)
        doc.setFillColor(225, 246, 240)
        doc.rect(margin, cursorY - 13, pageWidth - margin * 2, 19, 'F')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(10)
        doc.text(headings[label], margin + 8, cursorY)
        cursorY += 20
      }
      drawField(label, value)
    }
  }

  return doc
}

export const createPdfBlob = (connections: ConnectionDraft[]) => {
  const doc = buildPdfDocument(connections)
  return doc.output('blob')
}

export const exportToPdf = (connections: ConnectionDraft[]) => {
  const blob = createPdfBlob(connections)
  downloadBlob(blob, 'impact-energy-aansluitingen.pdf')
}

export const previewPdf = (connections: ConnectionDraft[]) => {
  const doc = buildPdfDocument(connections)
  doc.save('impact-energy-aansluitingen.pdf')
}

export const getExportColumns = () => EXPORT_COLUMNS

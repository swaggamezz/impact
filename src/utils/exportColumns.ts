export const EXPORT_COLUMNS: Array<{ key: string; label: string }> = [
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

/** Zoveel eigen kolomnamen komen in een ander bestand niet toevallig voor. */
const OWN_EXPORT_MATCHES = 20
const keyByLabel = new Map(EXPORT_COLUMNS.map(({ key, label }) => [label.toLowerCase(), key]))
// Deze kolommen worden bij het exporteren berekend en horen niet terug in het dossier.
const COMPUTED = new Set([
  'unit', 'status', 'addressWarning', 'createdAt', 'source', 'sourceFile', 'uploadedAt', 'warnings',
])

/** Herkent een bestand dat met deze app gemaakt is; dan staat per kolom vast wat erin zit. */
export const readOwnHeaders = (headers: string[]): Map<number, string> | null => {
  const keys = headers.map((header) => keyByLabel.get(header.trim().toLowerCase()))
  if (new Set(keys.filter(Boolean)).size < OWN_EXPORT_MATCHES) return null
  return new Map(
    keys.flatMap((key, index) => (key && !COMPUTED.has(key) ? [[index, key] as const] : [])),
  )
}

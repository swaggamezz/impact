import {
  TELEMETRY_CODE_UNKNOWN,
  createDraftConnection,
  type Connection,
  type ConnectionDraft,
  type ConnectionProduct,
  type ConnectionSource,
  type MarketSegment,
} from '../models/connection'
import { findEanCodes } from '../utils/ean'
import { normalizePostcode } from '../utils/normalize'

type ConnectionField = keyof Connection

const LABEL_ALIASES: Partial<Record<ConnectionField, string[]>> = {
  id: ['id'],
  eanCode: [
    'ean',
    'ean code',
    'ean-code',
    'ean nr',
    'ean nummer',
    'eancode',
    'ean aansluiting',
    'aansluitnummer',
  ],
  product: [
    'product',
    'energieproduct',
    'soort product',
    'soort energie',
    'energiesoort',
    'commodity',
    'energie type',
    'type product',
  ],
  tenaamstelling: [
    'tenaamstelling',
    'naam op contract',
    'naam op factuur',
    'contractant',
    'contract naam',
    'factuurnaam',
    'bedrijfsnaam',
    'klantnaam',
    'klant',
    'naam klant',
    'naam',
    'juridische naam',
    'statutaire naam',
    'handelsnaam',
  ],
  companyActive: [
    'status bedrijf',
    'actief',
    'inactief',
    'active status',
  ],
  kvkNumber: ['kvk', 'kvk nummer', 'kvk-nummer', 'kvk nr'],
  iban: ['iban', 'rekeningnummer', 'account number', 'bankrekening'],
  authorizedSignatory: [
    'tekenbevoegde',
    'tekenbevoegd',
    'tekenbevoegde volgens kvk',
    'vertegenwoordiger',
  ],
  authorizedSignatoryRole: [
    'rol tekenbevoegde',
    'functie tekenbevoegde',
    'signatory role',
  ],
  legalForm: ['rechtsvorm', 'juridische vorm', 'legal form'],
  contactEmail: ['contact email', 'e-mail contact', 'email contact', 'email'],
  contactPhone: ['contact telefoon', 'telefoon', 'phone', 'telefoonnummer'],
  website: ['website', 'web', 'url'],
  invoiceEmail: ['factuur email', 'factuur e-mail', 'billing email'],
  vatNumber: ['btw', 'btw nummer', 'vat', 'vat number'],
  department: ['afdeling', 'department', 'dept'],
  deliveryStreet: ['adres', 'leveringsadres', 'aansluitadres', 'straat', 'straatnaam', 'straat naam', 'adres straat'],
  deliveryHouseNumber: ['huisnummer', 'huis nummer', 'hnr', 'huisnr', 'huis nr'],
  deliveryHouseNumberAddition: [
    'toevoeging',
    'huisnummer toevoeging',
    'huisnr toevoeging',
    'bus',
    'bis',
    'app',
  ],
  deliveryPostcode: ['postcode', 'post code', 'postal code', 'zip'],
  deliveryCity: ['plaats', 'stad', 'city', 'woonplaats'],
  invoiceStreet: ['factuuradres', 'factuurstraat', 'straat factuur', 'factuuradres straat'],
  invoiceHouseNumber: ['factuur huisnummer', 'huisnummer factuur', 'factuur huis nr'],
  invoiceHouseNumberAddition: [
    'factuur toevoeging',
    'toevoeging factuur',
    'factuur bus',
  ],
  invoicePostcode: ['factuur postcode', 'postcode factuur'],
  invoiceCity: ['factuur plaats', 'plaats factuur'],
  gridOperator: ['netbeheerder', 'grid operator', 'netbeheerder naam'],
  supplier: ['leverancier', 'energieleverancier', 'supplier'],
  marketSegment: ['marktsegment', 'segment', 'kv/gv', 'markt segment', 'segmentatie'],
  telemetryCode: [
    'telemetriecode',
    'telemetrycode',
    'meetcode',
    'meet code',
  ],
  telemetryType: ['telemetrie', 'telemetry', 'telemetrie type', 'telemetrie aanwezig'],
  meterNumber: ['meternummer', 'meter nummer', 'meter nr', 'meternr'],
  contractNumber: ['contractnummer', 'contractnr', 'contract nummer', 'contract nr'],
  contractEnd: ['einddatum contract', 'contracteinddatum', 'einddatum', 'einddatum levering', 'contract tot', 'einde contract'],
  annualUsageNormal: ['jaarverbruik', 'verbruik', 'sjv', 'standaard jaarverbruik', 'jaarverbruik hoog', 'jaarverbruik normaal', 'verbruik hoog', 'jaargebruik hoog', 'jaarverbruik normaal of enkel'],
  annualUsageLow: ['jaarverbruik laag', 'verbruik laag', 'jaargebruik laag'],
  status: ['status', 'fase'],
  notes: ['notities', 'opmerking', 'remarks', 'opmerkingen'],
  createdAt: ['aangemaakt', 'created'],
  source: ['bron', 'source'],
  invoiceSameAsDelivery: ['factuuradres gelijk aan leveringsadres', 'factuuradres hetzelfde'],
  addressWarning: [],
}

const ADDRESS_LABELS = {
  delivery: ['leveringsadres', 'aansluitadres', 'adres aansluiting', 'adres aansluit', 'klantadres'],
  invoice: ['factuuradres', 'facturatieadres', 'billing address', 'postadres'],
}

const ADDRESS_IGNORE_WORDS = ['leverancier', 'netbeheerder', 'afzender']

const GENERIC_ADDRESS_ALIASES = ['adres', 'locatie adres', 'adres locatie', 'adresregel', 'adres regel']

export const normalizeLabel = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const levenshtein = (a: string, b: string) => {
  if (a === b) return 0
  if (!a) return b.length
  if (!b) return a.length
  const matrix = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = 0; i <= a.length; i += 1) matrix[i][0] = i
  for (let j = 0; j <= b.length; j += 1) matrix[0][j] = j
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      )
    }
  }
  return matrix[a.length][b.length]
}

// Interne velden mogen nooit uit een bestand komen: een kolom "ID" zou anders
// bestaande aansluitingen overschrijven.
const INTERNAL_FIELDS = new Set<ConnectionField>(['id', 'createdAt', 'source', 'addressWarning'])
const ALIAS_LIST = (Object.entries(LABEL_ALIASES) as Array<[ConnectionField, string[]]>)
  .filter(([field]) => !INTERNAL_FIELDS.has(field))
  .flatMap(([field, aliases]) => aliases.map((alias) => ({ field, alias: normalizeLabel(alias) })))

const INVOICE_VARIANTS: Partial<Record<ConnectionField, ConnectionField>> = {
  deliveryStreet: 'invoiceStreet',
  deliveryHouseNumber: 'invoiceHouseNumber',
  deliveryHouseNumberAddition: 'invoiceHouseNumberAddition',
  deliveryPostcode: 'invoicePostcode',
  deliveryCity: 'invoiceCity',
  contactEmail: 'invoiceEmail',
}

export const matchLabelToField = (label: string): ConnectionField | null => {
  const normalized = normalizeLabel(label)
  if (!normalized) return null

  if (normalized.includes('telemetrie') || normalized.includes('telemetry')) {
    if (normalized.includes('code') || normalized.includes('meet')) {
      return 'telemetryCode'
    }
    return 'telemetryType'
  }

  // Van zeker naar onzeker: exact, daarna het langste alias dat als hele woorden
  // in het label staat, en pas dan een kleine typefout.
  for (const { field, alias } of ALIAS_LIST) {
    if (alias === normalized) return field
  }

  let best: { field: ConnectionField; length: number } | null = null
  for (const { field, alias } of ALIAS_LIST) {
    if (alias.length < 3 || !` ${normalized} `.includes(` ${alias} `)) continue
    if (!best || alias.length > best.length) best = { field, length: alias.length }
  }
  if (best) return INVOICE_VARIANTS[best.field] && /\b(factuur|facturatie)/.test(normalized)
    ? INVOICE_VARIANTS[best.field]!
    : best.field

  let bestField: ConnectionField | null = null
  let bestScore = 0.2
  for (const { field, alias } of ALIAS_LIST) {
    if (alias.length < 5) continue
    const score = levenshtein(normalized, alias) / Math.max(normalized.length, alias.length)
    if (score <= bestScore) {
      bestScore = score
      bestField = field
    }
  }
  return bestField
}

export const normalizeEAN = (value: string) => value.replace(/\D/g, '').slice(0, 18)

export const normalizeProduct = (value: string): ConnectionProduct | undefined => {
  const normalized = value.toLowerCase()
  if (normalized.includes('elek')) return 'Elektra'
  if (normalized.includes('gas')) return 'Gas'
  if (normalized.includes('water')) return 'Water'
  if (normalized.includes('warm')) return 'Warmte'
  if (normalized.includes('onbek') || normalized.includes('unknown')) {
    return 'Onbekend'
  }
  return undefined
}

export const normalizeMarketSegment = (value: string): MarketSegment | undefined => {
  const normalized = value.toLowerCase()
  const match = value.toUpperCase().match(/\b(KV|GV)\b/)
  if (match) return match[1] as MarketSegment
  if (
    normalized.includes('onbek') ||
    normalized.includes('nvt') ||
    normalized.includes('niet bekend') ||
    normalized.includes('unknown')
  ) {
    return 'Onbekend'
  }
  return undefined
}

export const normalizeTelemetry = (value: string) => {
  const normalized = value.toLowerCase()
  if (normalized.includes('slim')) {
    return 'Slimme meter'
  }
  if (normalized.includes('maand')) {
    return 'Maandbemeten'
  }
  if (normalized.includes('jaar')) {
    return 'Jaarbemeten'
  }
  if (normalized.includes('continu') || normalized.includes('kwartier')) {
    return 'Continu (kwartierwaarden)'
  }
  if (
    normalized.includes('onbek') ||
    normalized.includes('niet bekend') ||
    normalized.includes('unknown') ||
    normalized.includes('onduidelijk') ||
    normalized.includes('ja') ||
    normalized.includes('aanwezig') ||
    normalized.includes('yes') ||
    normalized.includes('nee') ||
    normalized.includes('geen') ||
    normalized.includes('niet') ||
    normalized.includes('no')
  ) {
    return 'Onbekend'
  }
  if (
    normalized.trim() === 'telemetrie' ||
    normalized.trim() === 'telemetry'
  ) {
    return ''
  }
  return value.trim()
}

export const normalizeTelemetryCode = (value: string) => {
  const normalized = value.trim()
  if (!normalized) return ''
  const lower = normalized.toLowerCase()
  if (
    lower === 'onbekend' ||
    lower === 'unknown' ||
    lower === 'nvt' ||
    lower === 'n.v.t.'
  ) {
    return TELEMETRY_CODE_UNKNOWN
  }
  return normalized.toUpperCase().replace(/\s+/g, '')
}

export const normalizeIban = (value: string) =>
  value.replace(/\s+/g, '').toUpperCase()

export const parseAddress = (value: string) => {
  const trimmed = value.trim()
  const cleaned = trimmed.split(',')[0].trim()
  if (!cleaned || cleaned.includes(':')) return null
  const digitCount = cleaned.replace(/\D/g, '').length
  if (digitCount > 6) return null
  const match = cleaned.match(/^(.+?)\s+(\d{1,6})\s*([A-Za-z0-9\-/]*)?$/)
  if (!match) return null
  return {
    street: match[1].trim(),
    houseNumber: match[2],
    houseNumberAddition: match[3]?.trim() || undefined,
  }
}

const lineHasIgnoreWord = (line: string) => {
  const normalized = normalizeLabel(line)
  return ADDRESS_IGNORE_WORDS.some((word) =>
    normalized.includes(normalizeLabel(word)),
  )
}

const getValueAfterSeparator = (line: string) => {
  const match = line.match(/[:-]\s*(.+)$/)
  return match?.[1]?.trim() ?? ''
}

const extractAddressCandidate = (lines: string[], index: number) => {
  const candidates = [
    getValueAfterSeparator(lines[index]),
    lines[index + 1],
    lines[index + 2],
    lines[index + 3],
  ].filter(Boolean) as string[]

  let address = null as ReturnType<typeof parseAddress> | null
  let postcodeCity: ReturnType<typeof findPostcodeAndCity> | null = null

  for (const candidate of candidates) {
    if (!address) {
      address = parseAddress(candidate)
    }
    if (!postcodeCity) {
      postcodeCity = findPostcodeAndCity(candidate, false)
    }
  }

  if (!address && !postcodeCity) return null

  return {
    street: address?.street,
    houseNumber: address?.houseNumber,
    houseNumberAddition: address?.houseNumberAddition,
    postcode: postcodeCity?.postcode,
    city: postcodeCity?.city,
    isSupplier: candidates.some((candidate) => lineHasIgnoreWord(candidate)),
  }
}

const selectAddressCandidate = (
  candidates: Array<
    ReturnType<typeof extractAddressCandidate> & { isSupplier?: boolean }
  >,
) => {
  if (candidates.length === 0) return { address: null, warning: undefined }
  const clean = candidates.find((candidate) => !candidate?.isSupplier)
  if (clean) return { address: clean, warning: undefined }
  return {
    address: candidates[0],
    warning: 'Dit lijkt mogelijk het leverancieradres - controleer.',
  }
}

const POSTCODE_CITY_REGEX =
  /(\d{4}\s?[A-Z]{2}|\d{4})\s+([A-Za-z][A-Za-z\s-]+)(?:,|$)/

export const findPostcodeAndCity = (text: string, skipSupplier = true) => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[.,;]+$/, '').trim())
  for (const line of lines) {
    if (skipSupplier && lineHasIgnoreWord(line)) {
      continue
    }
    const match = line.match(POSTCODE_CITY_REGEX)
    if (match) {
      const possibleNlPostcode = /\d{4}\s?[A-Z]{2}/.test(line)
      if (
        match[1].length === 4 &&
        match[2].trim().length === 2 &&
        possibleNlPostcode
      ) {
        continue
      }
      return {
        postcode: normalizePostcode(match[1]),
        city: match[2].trim(),
      }
    }
  }
  return null
}

const lineHasLabel = (line: string, labels: string[]) => {
  const normalized = normalizeLabel(line)
  return labels.some((label) =>
    normalized.includes(normalizeLabel(label)),
  )
}

const extractLabeledAddresses = (lines: string[]) => {
  const deliveryCandidates = []
  const invoiceCandidates = []

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (lineHasLabel(line, ADDRESS_LABELS.delivery)) {
      const candidate = extractAddressCandidate(lines, i)
      if (candidate) {
        deliveryCandidates.push(candidate)
      }
    }
    if (lineHasLabel(line, ADDRESS_LABELS.invoice)) {
      const candidate = extractAddressCandidate(lines, i)
      if (candidate) {
        invoiceCandidates.push(candidate)
      }
    }
  }

  const deliverySelection = selectAddressCandidate(deliveryCandidates)
  const invoiceSelection = selectAddressCandidate(invoiceCandidates)

  return {
    delivery: deliverySelection.address,
    invoice: invoiceSelection.address,
    warning: deliverySelection.warning,
  }
}

const isEanMarker = (line: string) => {
  const lower = line.toLowerCase()
  if (findEanCodes(line).length > 0) return true
  return /\bean\b/.test(lower) && /\d{6,}/.test(line)
}

const isHeadingMarker = (line: string) => {
  const lower = line.toLowerCase()
  return (
    lower.startsWith('aansluiting') ||
    lower.startsWith('aansluitnaam') ||
    lower.startsWith('aansluitnummer')
  )
}

const splitByMarkers = (lines: string[], useHeadingMarkers: boolean) => {
  const blocks: string[] = []
  let current: string[] = []
  let hasPrimaryMarker = false
  let markerCount = 0

  for (const line of lines) {
    const marker = isEanMarker(line) || (useHeadingMarkers && isHeadingMarker(line))
    if (marker) {
      markerCount += 1
      if (current.length > 0 && hasPrimaryMarker) {
        blocks.push(current.join('\n'))
        current = []
        hasPrimaryMarker = false
      }
      hasPrimaryMarker = true
    }
    current.push(line)
  }

  if (current.length > 0) {
    blocks.push(current.join('\n'))
  }

  if (blocks.length > 1 && markerCount > 1) {
    return blocks
  }

  return null
}

const splitIntoBlocks = (text: string, splitMode: 'auto' | 'none' = 'auto') => {
  const trimmed = text.trim()
  if (!trimmed) return []
  if (splitMode === 'none') return [trimmed]
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const hasEans = findEanCodes(trimmed).length > 0
  const markerBlocks = splitByMarkers(lines, !hasEans)
  if (markerBlocks) return markerBlocks

  const blocks = trimmed
    .split(/\n{2,}|\r\n{2,}/g)
    .map((block) => block.trim())
    .filter(Boolean)

  return blocks.length > 0 ? blocks : [trimmed]
}

const extractFieldsFromBlock = (block: string) => {
  const fields: Partial<ConnectionDraft> = {}
  const lines = block
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const labeledAddresses = extractLabeledAddresses(lines)
  if (labeledAddresses.delivery) {
    fields.deliveryStreet ??= labeledAddresses.delivery.street
    fields.deliveryHouseNumber ??= labeledAddresses.delivery.houseNumber
    if (labeledAddresses.delivery.houseNumberAddition) {
      fields.deliveryHouseNumberAddition ??=
        labeledAddresses.delivery.houseNumberAddition
    }
    fields.deliveryPostcode ??= labeledAddresses.delivery.postcode
    fields.deliveryCity ??= labeledAddresses.delivery.city
  }
  if (labeledAddresses.invoice) {
    fields.invoiceStreet ??= labeledAddresses.invoice.street
    fields.invoiceHouseNumber ??= labeledAddresses.invoice.houseNumber
    if (labeledAddresses.invoice.houseNumberAddition) {
      fields.invoiceHouseNumberAddition ??=
        labeledAddresses.invoice.houseNumberAddition
    }
    fields.invoicePostcode ??= labeledAddresses.invoice.postcode
    fields.invoiceCity ??= labeledAddresses.invoice.city
    fields.invoiceSameAsDelivery = false
  }
  if (labeledAddresses.warning) {
    fields.addressWarning ??= labeledAddresses.warning
  }

  const assignTextField = (field: ConnectionField, value: string) => {
    if (
      field === 'id' ||
      field === 'createdAt' ||
      field === 'source' ||
      field === 'addressWarning'
    ) {
      return
    }
    ;(fields as Record<string, string>)[field] ??= value
  }

  const applyAddressValue = (
    target: 'delivery' | 'invoice',
    label: string,
    rawValue: string,
  ) => {
    if (lineHasIgnoreWord(label)) {
      fields.addressWarning ??=
        'Dit lijkt mogelijk het leverancieradres - controleer.'
      return true
    }
    const address = parseAddress(rawValue)
    const postcodeCity = findPostcodeAndCity(rawValue)

    if (target === 'delivery') {
      if (address) {
        fields.deliveryStreet ??= address.street
        fields.deliveryHouseNumber ??= address.houseNumber
        if (address.houseNumberAddition) {
          fields.deliveryHouseNumberAddition ??= address.houseNumberAddition
        }
      }
      if (postcodeCity) {
        fields.deliveryPostcode ??= postcodeCity.postcode
        fields.deliveryCity ??= postcodeCity.city
      }
    } else {
      if (address) {
        fields.invoiceStreet ??= address.street
        fields.invoiceHouseNumber ??= address.houseNumber
        if (address.houseNumberAddition) {
          fields.invoiceHouseNumberAddition ??= address.houseNumberAddition
        }
      }
      if (postcodeCity) {
        fields.invoicePostcode ??= postcodeCity.postcode
        fields.invoiceCity ??= postcodeCity.city
      }
      fields.invoiceSameAsDelivery = false
    }
    return true
  }

  const applyLabelValue = (label: string, value: string) => {
    if (
      GENERIC_ADDRESS_ALIASES.some((alias) =>
        normalizeLabel(label).includes(normalizeLabel(alias)),
      )
    ) {
      const target = lineHasLabel(label, ADDRESS_LABELS.invoice)
        ? 'invoice'
        : 'delivery'
      return applyAddressValue(target, label, value)
    }

    const field = matchLabelToField(label)
    if (!field) return false
    const normalizedValue = value.trim()
    if (!normalizedValue) return true
    switch (field) {
      case 'eanCode':
        fields.eanCode ??= normalizeEAN(normalizedValue)
        break
      case 'kvkNumber':
        fields.kvkNumber ??= normalizedValue.replace(/\D/g, '')
        break
      case 'iban':
        fields.iban ??= normalizeIban(normalizedValue)
        break
      case 'deliveryPostcode': {
        const postcodeCity = findPostcodeAndCity(normalizedValue)
        if (postcodeCity) {
          fields.deliveryPostcode ??= postcodeCity.postcode
          fields.deliveryCity ??= postcodeCity.city
        } else {
          fields.deliveryPostcode ??= normalizePostcode(normalizedValue)
        }
        break
      }
      case 'invoicePostcode': {
        const postcodeCity = findPostcodeAndCity(normalizedValue)
        if (postcodeCity) {
          fields.invoicePostcode ??= postcodeCity.postcode
          fields.invoiceCity ??= postcodeCity.city
        } else {
          fields.invoicePostcode ??= normalizePostcode(normalizedValue)
        }
        fields.invoiceSameAsDelivery = false
        break
      }
      case 'product': {
        const product = normalizeProduct(normalizedValue)
        fields.product ??= product ?? (normalizedValue as ConnectionProduct)
        break
      }
      case 'marketSegment': {
        const segment = normalizeMarketSegment(normalizedValue)
        fields.marketSegment ??= segment ?? (normalizedValue as MarketSegment)
        break
      }
      case 'deliveryStreet': {
        const address = parseAddress(normalizedValue)
        if (address) {
          fields.deliveryStreet ??= address.street
          fields.deliveryHouseNumber ??= address.houseNumber
          if (address.houseNumberAddition) {
            fields.deliveryHouseNumberAddition ??= address.houseNumberAddition
          }
        } else {
          fields.deliveryStreet ??= normalizedValue
        }
        break
      }
      case 'invoiceStreet': {
        const address = parseAddress(normalizedValue)
        if (address) {
          fields.invoiceStreet ??= address.street
          fields.invoiceHouseNumber ??= address.houseNumber
          if (address.houseNumberAddition) {
            fields.invoiceHouseNumberAddition ??= address.houseNumberAddition
          }
        } else {
          fields.invoiceStreet ??= normalizedValue
        }
        fields.invoiceSameAsDelivery = false
        break
      }
      case 'telemetryType':
        {
          const telemetry = normalizeTelemetry(normalizedValue)
          if (telemetry) {
            fields.telemetryType ??= telemetry
          }
        }
        break
      case 'telemetryCode':
        fields.telemetryCode ??= normalizeTelemetryCode(normalizedValue)
        break
      case 'invoiceSameAsDelivery':
        if (normalizedValue.toLowerCase().includes('nee')) {
          fields.invoiceSameAsDelivery = false
        }
        if (normalizedValue.toLowerCase().includes('ja')) {
          fields.invoiceSameAsDelivery = true
        }
        break
      default:
        assignTextField(field, normalizedValue)
    }
    return true
  }

  for (const line of lines) {
    const labelValueMatch = line.match(/^(.+?)[:-]\s*(.+)$/)
    const spacedMatch = line.match(/^(.+?)\s{2,}(.+)$/)
    const looseMatch = line.match(
      /^([A-Za-z][A-Za-z0-9\s/-]{2,25})\s+(.+)$/,
    )
    const match = labelValueMatch ?? spacedMatch ?? looseMatch
    if (match) {
      const label = match[1]
      const value = match[2]
      if (applyLabelValue(label, value)) {
        continue
      }
    }
  }

  if (!fields.eanCode) {
    const eans = findEanCodes(block)
    if (eans.length > 0) {
      fields.eanCode = eans[0]
    }
  }

  if (!fields.product) {
    const product = normalizeProduct(block)
    if (product) fields.product = product
  }

  if (!fields.marketSegment) {
    const segment = normalizeMarketSegment(block)
    if (segment) fields.marketSegment = segment
  }

  if (!fields.kvkNumber) {
    const kvkMatch = block.replace(/\s+/g, ' ').match(/\b(\d{8})\b/)
    if (kvkMatch) {
      fields.kvkNumber = kvkMatch[1]
    }
  }

  if (!fields.telemetryType) {
    const telemetryLine = lines.find((line) => {
      const normalized = normalizeLabel(line)
      return normalized.includes('telemetrie') || normalized.includes('telemetry')
    })
    if (telemetryLine) {
      const telemetry = normalizeTelemetry(telemetryLine)
      if (telemetry) {
        fields.telemetryType = telemetry
      }
    }
  }

  const safeLines = lines.filter((line) => !lineHasIgnoreWord(line))

  if (!fields.deliveryStreet || !fields.deliveryHouseNumber) {
    const addressLine = safeLines.find((line) => parseAddress(line))
    const address = addressLine ? parseAddress(addressLine) : null
    if (address) {
      fields.deliveryStreet ??= address.street
      fields.deliveryHouseNumber ??= address.houseNumber
      if (address.houseNumberAddition) {
        fields.deliveryHouseNumberAddition ??= address.houseNumberAddition
      }
    }
  }

  if (!fields.deliveryPostcode || !fields.deliveryCity) {
    const postcodeCity = findPostcodeAndCity(safeLines.join('\n'))
    if (postcodeCity) {
      fields.deliveryPostcode ??= postcodeCity.postcode
      fields.deliveryCity ??= postcodeCity.city
    }
  }

  if (
    (!fields.deliveryStreet || !fields.deliveryHouseNumber) &&
    lines.some((line) => lineHasIgnoreWord(line))
  ) {
    const supplierAddressLine = lines.find(
      (line) => lineHasIgnoreWord(line) && parseAddress(line),
    )
    const address = supplierAddressLine
      ? parseAddress(supplierAddressLine)
      : null
    if (address) {
      fields.deliveryStreet ??= address.street
      fields.deliveryHouseNumber ??= address.houseNumber
      if (address.houseNumberAddition) {
        fields.deliveryHouseNumberAddition ??= address.houseNumberAddition
      }
      fields.addressWarning ??=
        'Dit lijkt mogelijk het leverancieradres - controleer.'
    }
  }

  if (
    (!fields.deliveryPostcode || !fields.deliveryCity) &&
    lines.some((line) => lineHasIgnoreWord(line))
  ) {
    const supplierPostcodeCity = findPostcodeAndCity(
      lines.join('\n'),
      false,
    )
    if (supplierPostcodeCity) {
      fields.deliveryPostcode ??= supplierPostcodeCity.postcode
      fields.deliveryCity ??= supplierPostcodeCity.city
      fields.addressWarning ??=
        'Dit lijkt mogelijk het leverancieradres - controleer.'
    }
  }

  if (
    fields.invoiceStreet ||
    fields.invoiceHouseNumber ||
    fields.invoicePostcode ||
    fields.invoiceCity
  ) {
    fields.invoiceSameAsDelivery = false
  }

  return fields
}

export const extractConnectionsFromText = (
  text: string,
  {
    source = 'OCR_PHOTO',
    allowMultiple = true,
    splitMode = 'auto',
  }: {
    source?: ConnectionSource
    allowMultiple?: boolean
    splitMode?: 'auto' | 'none'
  } = {},
) => {
  const blocks = splitIntoBlocks(text, splitMode)
  const targetBlocks = allowMultiple ? blocks : blocks.slice(0, 1)
  const connections: ConnectionDraft[] = []

  for (const block of targetBlocks) {
    const fields = extractFieldsFromBlock(block)
    const eans = findEanCodes(block)
    if (allowMultiple && eans.length > 1) {
      for (const ean of eans) {
        connections.push({
          ...createDraftConnection(source),
          ...fields,
          eanCode: ean,
        })
      }
    } else {
      if (eans.length > 0 && !fields.eanCode) {
        fields.eanCode = eans[0]
      }
      connections.push({
        ...createDraftConnection(source),
        ...fields,
      })
    }
  }

  return connections.filter((connection) =>
    Object.keys(connection).some(
      (key) =>
        key !== 'id' &&
        key !== 'createdAt' &&
        key !== 'source' &&
        key !== 'telemetryCode' &&
        key !== 'invoiceSameAsDelivery' &&
        key !== 'addressWarning',
    ),
  )
}

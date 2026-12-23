import {
  TELEMETRY_CODE_UNKNOWN,
  type ConnectionDraft,
} from '../models/connection'

const FIXED_FIELDS = new Set<string>([
  'id',
  'createdAt',
  'source',
  'uncertainFields',
  'origin',
  'evidence',
  'notes',
  'addressWarning',
  'invoiceSameAsDelivery',
])

const FIELD_LABELS: Record<string, string> = {
  tenaamstelling: 'tenaamstelling',
  kvkNumber: 'KvK',
  iban: 'IBAN',
  supplier: 'leverancier',
  meterNumber: 'meternummer',
  product: 'product',
  marketSegment: 'marktsegment',
  gridOperator: 'netbeheerder',
  annualUsageNormal: 'jaarverbruik',
  annualUsageLow: 'jaarverbruik laag',
}

const ADDRESS_GROUPS = ['delivery', 'invoice'].map((prefix) => [
  `${prefix}Street`,
  `${prefix}HouseNumber`,
  `${prefix}HouseNumberAddition`,
  `${prefix}Postcode`,
  `${prefix}City`,
])

export const isEmptyValue = (value: unknown) =>
  value === undefined ||
  value === null ||
  String(value).trim() === '' ||
  value === 'Onbekend' ||
  value === TELEMETRY_CODE_UNKNOWN

const comparable = (value: unknown) =>
  String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

const joinUnique = (separator: string, ...values: Array<string | undefined>) =>
  [...new Set(values.flatMap((value) => (value ?? '').split(separator)).map((v) => v.trim()))]
    .filter(Boolean)
    .join(separator)

/** Vult lege velden van `base` aan met `extra`. Adressen gaan per adres als geheel. */
export const mergeConnection = (
  base: ConnectionDraft,
  extra: ConnectionDraft,
): ConnectionDraft => {
  const result = { ...base } as Record<string, unknown>
  const other = extra as Record<string, unknown>
  const uncertain = new Set(base.uncertainFields ?? [])
  const otherUncertain = new Set(extra.uncertainFields ?? [])
  const conflicts: string[] = []

  const take = (field: string) => {
    result[field] = other[field]
    if (otherUncertain.has(field)) uncertain.add(field)
    else uncertain.delete(field)
  }

  for (const [groupIndex, fields] of ADDRESS_GROUPS.entries()) {
    const required = [fields[0], fields[1], fields[3]]
    const baseKey = required.map((field) => comparable(result[field])).join('|')
    const otherKey = required.map((field) => comparable(other[field])).join('|')
    const baseCount = fields.filter((field) => !isEmptyValue(result[field])).length
    const otherCount = fields.filter((field) => !isEmptyValue(other[field])).length
    if (otherCount === 0) continue
    const compatible = required.every(
      (field) =>
        isEmptyValue(result[field]) ||
        isEmptyValue(other[field]) ||
        comparable(result[field]) === comparable(other[field]),
    )
    if (baseCount === 0 || compatible) {
      for (const field of fields) if (isEmptyValue(result[field])) take(field)
      if (groupIndex === 1 && baseCount === 0) result.invoiceSameAsDelivery = false
    } else if (baseKey !== otherKey) {
      conflicts.push(
        `${groupIndex === 0 ? 'leveringsadres' : 'factuuradres'} ook gelezen als ${fields
          .map((field) => other[field])
          .filter((value) => !isEmptyValue(value))
          .join(' ')}`,
      )
      if (groupIndex === 0) fields.forEach((field) => uncertain.add(field))
    }
  }

  const addressFields = new Set(ADDRESS_GROUPS.flat())
  for (const field of Object.keys(other)) {
    if (FIXED_FIELDS.has(field) || addressFields.has(field) || isEmptyValue(other[field])) continue
    if (isEmptyValue(result[field])) {
      take(field)
    } else if (comparable(result[field]) !== comparable(other[field]) && FIELD_LABELS[field]) {
      conflicts.push(`${FIELD_LABELS[field]} ook gelezen als ${String(other[field])}`)
      uncertain.add(field)
    }
  }

  const conflictNote = conflicts.length
    ? `Verschil tussen bronnen: ${conflicts.join('; ')}.`
    : undefined
  const merged = result as ConnectionDraft
  merged.uncertainFields = uncertain.size > 0 ? [...uncertain] : undefined
  merged.origin = joinUnique('; ', base.origin, extra.origin) || undefined
  merged.evidence = base.evidence || extra.evidence
  merged.notes = joinUnique('\n', base.notes, extra.notes, conflictNote) || undefined
  merged.addressWarning = base.addressWarning || extra.addressWarning
  return merged
}

const eanKey = (connection: ConnectionDraft) => {
  const digits = (connection.eanCode ?? '').replace(/\D/g, '')
  return digits.length === 18 ? digits : null
}

/** Voegt aansluitingen met dezelfde EAN samen (bijv. twaalf maandfacturen). */
export const mergeByEan = (connections: ConnectionDraft[]) => {
  const result: ConnectionDraft[] = []
  const indexByEan = new Map<string, number>()
  let mergedCount = 0
  for (const connection of connections) {
    const key = eanKey(connection)
    const existing = key ? indexByEan.get(key) : undefined
    if (existing !== undefined) {
      result[existing] = mergeConnection(result[existing], connection)
      mergedCount += 1
      continue
    }
    if (key) indexByEan.set(key, result.length)
    result.push(connection)
  }
  return { connections: result, mergedCount }
}

import type { ConnectionDraft } from '../models/connection'
import { isValidIban, isValidKvk } from './validation'

const same = (value?: string) => (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const flag = (item: ConnectionDraft, fields: string[]): ConnectionDraft => ({
  ...item,
  uncertainFields: [...new Set([...(item.uncertainFields ?? []), ...fields])],
})

const IBAN = /\b(?:NL\d{2}\s?[A-Z]{4}(?:\s?\d){10}|BE\d{2}(?:\s?\d){12})\b/g
const CUSTOMER_IBAN =
  /incass|afschrijv|afgeschreven|machtiging|uw (?:bank)?rekening|rekeningnummer|(?:iban|rekening)[^\n]{0,15}(?:klant|contractant|afnemer)/i

/** Op een factuur staat vaak ook het IBAN van de leverancier. Dat mag nooit bij de klant belanden. */
const checkIban = (items: ConnectionDraft[], text: string) => {
  const found = new Map<string, boolean>()
  for (const match of text.matchAll(IBAN)) {
    const iban = match[0].replace(/\s/g, '')
    if (!isValidIban(iban)) continue
    const start = text.lastIndexOf('\n', match.index) + 1
    const end = text.indexOf('\n', match.index)
    const line = text.slice(Math.max(start, match.index - 120), end < 0 ? undefined : end)
    found.set(iban, found.get(iban) || CUSTOMER_IBAN.test(line))
  }
  const customer = [...found].filter(([, own]) => own).map(([iban]) => iban)
  // Eén IBAN op een factuur is vaak dat van de leverancier; in een contract juist dat van de klant.
  if (found.size === 1 && !/factuur\s*(?:nummer|datum|nr)/i.test(text)) return items
  return items.map((item) => {
    const iban = item.iban?.replace(/\s/g, '')
    if (!iban || !found.has(iban) || customer.includes(iban)) return item
    return flag(customer.length === 1 ? { ...item, iban: customer[0] } : item, ['iban'])
  })
}

const POSTCODE = /\b[1-9]\d{3}\s?[A-Z]{2}\b/g
const ADDRESS_FIELDS = [
  'deliveryStreet', 'deliveryHouseNumber', 'deliveryHouseNumberAddition', 'deliveryPostcode', 'deliveryCity',
] as const

const positionsOf = (ean: string, text: string) =>
  [...text.matchAll(new RegExp(`(?<!\\d)${ean.split('').join('[ .-]?')}(?!\\d)`, 'g'))].map(({ index }) => index)

/**
 * Bij een lijst met tussenkopjes schuift een rij soms naar het adres van de
 * volgende groep. Staat bij de rest het adres steeds erboven, dan hoort dat hier ook.
 */
const checkAddresses = (items: ConnectionDraft[], text: string) => {
  const postcodes = [...text.matchAll(POSTCODE)].map((match) => ({ at: match.index, code: same(match[0]) }))
  const around = items.map((item) => {
    const positions = item.eanCode ? positionsOf(item.eanCode, text) : []
    if (positions.length !== 1 || !item.deliveryPostcode) return null
    const [at] = positions
    const before = postcodes.filter((entry) => entry.at < at).at(-1)?.code
    const after = postcodes.find((entry) => entry.at > at)?.code
    return { before, after, own: same(item.deliveryPostcode) }
  })
  const differs = around.filter((entry) => entry && entry.before !== entry.after)
  const above = differs.filter((entry) => entry?.own === entry?.before).length
  const below = differs.filter((entry) => entry?.own === entry?.after).length
  if (above + below < 4 || Math.min(above, below) * 3 > Math.max(above, below)) return items
  return items.map((item, index) => {
    const entry = around[index]
    if (!entry) return item
    const expected = above > below ? entry.before : entry.after
    if (!expected || expected === entry.own) return item
    const example = items.find(
      (other, position) => same(other.deliveryPostcode) === expected && around[position]?.own === expected,
    )
    const address = example
      ? Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, example[field]]))
      : {}
    return flag({ ...item, ...address }, ADDRESS_FIELDS.filter((field) => item[field] || example?.[field]))
  })
}

const COMPANY =
  /(?:\b(?:Stichting|Vereniging|Co[öo]peratie)(?: +[A-Z][\w&'’.-]*)+|(?:[A-Z][\w&'’.-]* +(?:(?:&|en|van|de|der|den) +)*){1,6}(?:B\.?V\.?|N\.?V\.?|V\.?O\.?F\.?)(?![\w]))/g
const OTHER_PARTY =
  /liander|enexis|stedin|tennet|coteq|rendo|westland infra|fluvius|eneco|vattenfall|essent|engie|greenchoice|budget energie|energie direct|impact energy/i

const lineAt = (text: string, at: number) => {
  const end = text.indexOf('\n', at)
  return text.slice(text.lastIndexOf('\n', at) + 1, end < 0 ? undefined : end)
}

/** Een overzicht met meerdere BV's: de naam in de rij van de EAN gaat voor de naam bovenaan. */
const checkCompany = (items: ConnectionDraft[], text: string) =>
  items.map((source) => {
    // Een klant met "energie" in de naam wordt soms ook als leverancier ingevuld.
    const ownSupplier = source.supplier && same(source.supplier) === same(source.tenaamstelling)
    const item = ownSupplier ? { ...source, supplier: undefined } : source
    if (!item.eanCode) return item
    const lines = positionsOf(item.eanCode, text).map((at) => lineAt(text, at))
    const names = [...new Set(lines.flatMap((line) => line.match(COMPANY) ?? []))].filter(
      (name) => !OTHER_PARTY.test(name) && same(name) !== same(item.supplier),
    )
    if (names.length !== 1) return item
    const own = same(item.tenaamstelling)
    const [name] = names
    const numbers = [...new Set(lines.flatMap((line) => line.match(/(?<![\d.])\d{8}(?![\d.])/g) ?? []))].filter(
      (number) => number !== item.meterNumber,
    )
    if (own && (same(name).includes(own) || own.includes(same(name)))) {
      const replace = numbers.length === 1 && numbers[0] !== item.kvkNumber
      return replace && isValidKvk(numbers[0]) ? flag({ ...item, kvkNumber: numbers[0] }, ['kvkNumber']) : item
    }
    return flag(
      { ...item, tenaamstelling: name.trim(), kvkNumber: numbers.length === 1 ? numbers[0] : undefined },
      ['tenaamstelling', 'kvkNumber', ...(item.iban ? ['iban'] : [])],
    )
  })

const KVK = /(?:kvk|k\.v\.k\.|kamer van koophandel|handelsregister|chamber of commerce)[^\d\n]{0,40}(\d{8})(?!\d)/gi

/** Staan er meer KvK-nummers, dan is er vaak een van de leverancier. */
const checkKvk = (items: ConnectionDraft[], text: string) => {
  const found = new Map<string, string>()
  for (const match of text.matchAll(KVK)) {
    found.set(match[1], `${found.get(match[1]) ?? ''}\n${match[0]}`)
  }
  if (found.size < 2) return items
  const customer = [...found]
    .filter(([, label]) => /klant|contractant|afnemer|uw kvk|customer/i.test(label))
    .map(([number]) => number)
  return items.map((item) => {
    if (!item.kvkNumber || !found.has(item.kvkNumber) || customer.includes(item.kvkNumber)) return item
    return flag(customer.length === 1 ? { ...item, kvkNumber: customer[0] } : item, ['kvkNumber'])
  })
}

const escape = (value: string) => value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Soms laat de AI de letters van een postcode weg. "2042" lijkt dan op een Belgische postcode. */
const checkPostcode = (items: ConnectionDraft[], text: string) =>
  items.map((item) => {
    const code = item.deliveryPostcode?.trim() ?? ''
    if (!/^\d{4}$/.test(code)) return item
    const options = [...new Set((text.match(POSTCODE) ?? []).filter((found) => found.startsWith(code)))]
    if (options.length === 0) return item
    const beside =
      item.deliveryStreet &&
      new RegExp(`${escape(item.deliveryStreet)}\\s+${escape(item.deliveryHouseNumber ?? '')}[^\\n]{0,20}?(${code}\\s?[A-Z]{2})\\b`, 'i').exec(text)?.[1]
    const found = beside || (options.length === 1 ? options[0] : '')
    if (!found) return flag(item, ['deliveryPostcode'])
    const letters = found.slice(-2).toUpperCase()
    const city = item.deliveryCity?.trim()
    return {
      ...item,
      deliveryPostcode: `${code} ${letters}`,
      // De letters belanden dan soms voor de plaatsnaam: "KL Oss".
      deliveryCity: city?.startsWith(`${letters} `) ? city.slice(3) : item.deliveryCity,
    }
  })

/** Staan er datums in de rij van de EAN en hoort de einddatum daar niet bij, dan is het een andere rij. */
const checkContractEnd = (items: ConnectionDraft[], text: string) =>
  items.map((item) => {
    if (!item.eanCode || !item.contractEnd) return item
    const dates = positionsOf(item.eanCode, text).flatMap((at) =>
      [...lineAt(text, at).matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/g)].map(
        ([, day, month, year]) => `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
      ),
    )
    return dates.length === 0 || dates.includes(item.contractEnd) ? item : flag(item, ['contractEnd'])
  })

/** Controles met gewone code op wat de AI uit de tekst haalde. */
export const checkAgainstDocument = (items: ConnectionDraft[], text: string) =>
  checkContractEnd(
    checkCompany(checkAddresses(checkKvk(checkIban(checkPostcode(items, text), text), text), text), text),
    text,
  )

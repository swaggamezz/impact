import type { ConnectionDraft } from '../models/connection'
import { isValidIban } from './validation'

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

const COMPANY = /(?:^(?:stichting|vereniging|co[öo]peratie)\b.+|.+\b(?:b\.?v\.?|n\.?v\.?|v\.?o\.?f\.?))$/i
const OTHER_PARTY =
  /liander|enexis|stedin|tennet|coteq|rendo|westland infra|fluvius|eneco|vattenfall|essent|engie|greenchoice|budget energie|energie direct|impact energy/i

/** Staat er in de rij van een EAN een andere bedrijfsnaam, dan klopt de tenaamstelling waarschijnlijk niet. */
const checkCompany = (items: ConnectionDraft[], text: string) =>
  items.map((item) => {
    if (!item.eanCode || !item.tenaamstelling) return item
    const names = positionsOf(item.eanCode, text)
      .flatMap((at) => {
        const end = text.indexOf('\n', at)
        return text.slice(text.lastIndexOf('\n', at) + 1, end < 0 ? undefined : end).split(/\s{2,}/)
      })
      .map((cell) => cell.trim())
      .filter((cell) => COMPANY.test(cell) && !OTHER_PARTY.test(cell) && !/\d{8}/.test(cell))
    if (names.length === 0) return item
    const own = same(item.tenaamstelling)
    if (names.some((name) => same(name).includes(own) || own.includes(same(name)))) return item
    return flag(item, ['tenaamstelling', 'kvkNumber', 'iban'].filter((field) => item[field as 'iban']))
  })

/** Controles met gewone code op wat de AI uit de tekst haalde. */
export const checkAgainstDocument = (items: ConnectionDraft[], text: string) =>
  checkCompany(checkAddresses(checkIban(items, text), text), text)

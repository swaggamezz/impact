import type { ConnectionDraft as Draft } from '../models/connection'
import { isValidKvk, isValidIban, isValidPostcodeNLorBE } from './validation'

const normalized = (s?: string) =>
  (s || '').trim().toLowerCase().replace(/\s+/g, ' ')
const number = (d: Draft) => d.kvkNumber?.replace(/\s/g, '') || ''
export const canShareCompany = (d: Draft) =>
  isValidKvk(d.kvkNumber) && !!d.tenaamstelling?.trim()

export function billingAddress(source: Draft) {
  const prefix = source.invoiceSameAsDelivery === false ? 'invoice' : 'delivery'
  const invoiceStreet = source[`${prefix}Street`]
  const invoiceHouseNumber = source[`${prefix}HouseNumber`]
  const invoiceHouseNumberAddition =
    source[`${prefix}HouseNumberAddition`] || ''
  const invoiceCity = source[`${prefix}City`]
  const invoicePostcode = source[`${prefix}Postcode`]
  if (
    !invoiceStreet?.trim() ||
    !invoiceHouseNumber?.trim() ||
    !invoiceCity?.trim() ||
    !isValidPostcodeNLorBE(invoicePostcode)
  )
    return
  return {
    invoiceSameAsDelivery: false,
    invoiceStreet,
    invoiceHouseNumber,
    invoiceHouseNumberAddition,
    invoiceCity,
    invoicePostcode,
  }
}

export function prepareCompanyFill(
  chosen: Draft[],
  source: Draft,
  copyIban: boolean,
  copyInvoice: boolean,
) {
  const before: Draft[] = [],
    after: Draft[] = []
  let conflicts = 0
  if (!canShareCompany(source)) return { before, after, conflicts }
  const invoice = copyInvoice && billingAddress(source)
  for (const item of chosen) {
    if (item.id === source.id) continue
    const name = normalized(item.tenaamstelling)
    if (
      number(item)
        ? number(item) !== number(source)
        : name && name !== normalized(source.tenaamstelling)
    ) {
      conflicts++
      continue
    }
    const patch: Partial<Draft> = {}
    for (const key of [
      'tenaamstelling',
      'kvkNumber',
      'legalForm',
      'contactEmail',
      'contactPhone',
      'website',
      'invoiceEmail',
      'vatNumber',
      'authorizedSignatory',
      'authorizedSignatoryRole',
    ] as const) {
      if (
        key === 'authorizedSignatoryRole' &&
        (!source.authorizedSignatory?.trim() ||
          (item.authorizedSignatory?.trim() &&
            normalized(item.authorizedSignatory) !==
              normalized(source.authorizedSignatory)))
      )
        continue
      if (!item[key]?.trim() && source[key]?.trim()) patch[key] = source[key]
    }
    if (copyIban && !item.iban?.trim() && isValidIban(source.iban))
      patch.iban = source.iban
    if (
      invoice &&
      item.invoiceSameAsDelivery !== false &&
      ![
        item.invoiceStreet,
        item.invoiceCity,
        item.invoicePostcode,
        item.invoiceHouseNumber,
        item.invoiceHouseNumberAddition,
      ].some((v) => v?.trim())
    )
      Object.assign(patch, invoice)
    if (!Object.keys(patch).length) continue
    before.push(item)
    after.push({ ...item, ...patch })
  }
  return { before, after, conflicts }
}

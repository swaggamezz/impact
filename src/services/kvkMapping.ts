import { isEmptyValue } from '../utils/mergeConnections'
import type { ConnectionDraft } from '../models/connection'
import type { KvkProfile, KvkSignatory } from '../types/kvk'

const pickInvoiceAddress = (profile: KvkProfile) =>
  profile.postalAddress ?? profile.mainVisitingAddress

export const buildKvkPatch = (
  profile: KvkProfile,
  signatory?: KvkSignatory,
): Partial<ConnectionDraft> => {
  const patch: Partial<ConnectionDraft> = {
    kvkNumber: profile.kvkNumber,
  }

  const name = profile.legalName || profile.tradeName
  if (name) {
    patch.tenaamstelling = name
  }
  if (profile.legalName) {
    patch.legalName = profile.legalName
  }
  if (profile.tradeName || profile.tradeNames?.length) {
    patch.tradeName = profile.tradeName ?? profile.tradeNames?.[0]
  }
  if (profile.legalForm) {
    patch.legalForm = profile.legalForm
  }
  if (profile.companyActive) {
    patch.companyActive = profile.companyActive
  }

  if (profile.contactEmail) patch.contactEmail = profile.contactEmail
  if (profile.contactPhone) patch.contactPhone = profile.contactPhone
  if (profile.website) patch.website = profile.website
  if (profile.invoiceEmail) patch.invoiceEmail = profile.invoiceEmail
  if (profile.vatNumber) patch.vatNumber = profile.vatNumber

  if (signatory?.name) {
    patch.authorizedSignatory = signatory.name
  }
  if (signatory?.role) {
    patch.authorizedSignatoryRole = signatory.role
  }

  const address = pickInvoiceAddress(profile)
  if (address?.street) {
    // Als geheel vervangen, anders blijft bijv. een oude toevoeging staan.
    patch.invoiceSameAsDelivery = false
    patch.invoiceStreet = address.street
    patch.invoiceHouseNumber = address.houseNumber ?? ''
    patch.invoiceHouseNumberAddition = address.addition ?? ''
    patch.invoicePostcode = address.postcode ?? ''
    patch.invoiceCity = address.city ?? ''
  }

  return patch
}

const INVOICE_FIELDS = [
  'invoiceStreet',
  'invoiceHouseNumber',
  'invoiceHouseNumberAddition',
  'invoicePostcode',
  'invoiceCity',
] as const

/**
 * Vult alleen lege velden aan. Wat er op de factuur of het contract staat gaat
 * voor, want dat kan bewust afwijken van het KvK-register.
 */
export const fillFromKvk = (
  connection: ConnectionDraft,
  patch: Partial<ConnectionDraft>,
): ConnectionDraft => {
  const next = { ...connection } as Record<string, unknown>
  const invoiceFields = new Set<string>(INVOICE_FIELDS)
  for (const [field, value] of Object.entries(patch)) {
    if (field === 'invoiceSameAsDelivery' || invoiceFields.has(field)) continue
    if (isEmptyValue(next[field]) && !isEmptyValue(value)) next[field] = value
  }
  const hasInvoiceAddress = INVOICE_FIELDS.some((field) => !isEmptyValue(connection[field]))
  if (!hasInvoiceAddress && patch.invoiceStreet) {
    for (const field of INVOICE_FIELDS) next[field] = patch[field]
    next.invoiceSameAsDelivery = false
  }
  return next as ConnectionDraft
}

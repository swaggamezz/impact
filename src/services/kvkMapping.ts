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
    kvkChecked: true,
  }

  const name = profile.legalName || profile.tradeName
  if (name) {
    patch.tenaamstelling = name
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
  if (address)
    Object.assign(patch, {
      invoiceSameAsDelivery: false,
      invoiceStreet: address.street,
      invoiceHouseNumber: address.houseNumber,
      invoiceHouseNumberAddition: address.addition ?? '',
      invoicePostcode: address.postcode,
      invoiceCity: address.city,
    })
  return patch
}

export const applyKvkPatch = (
  connection: ConnectionDraft,
  patch: Partial<ConnectionDraft>,
) => ({
  ...connection,
  ...patch,
})

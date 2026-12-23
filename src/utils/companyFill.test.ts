import { it, expect } from 'vitest'
import { createDraftConnection } from '../models/connection'
import { prepareCompanyFill } from './companyFill'
const source = {
  ...createDraftConnection(),
  kvkNumber: '12345678',
  tenaamstelling: 'Vastgoed',
  authorizedSignatory: 'Emma',
  authorizedSignatoryRole: 'Directeur',
  deliveryHouseNumber: '10',
  deliveryStreet: 'Teststraat',
  deliveryCity: 'Rotterdam',
  deliveryPostcode: '3000AA',
  iban: 'NL91ABNA0417164300',
}
const target = {
  ...createDraftConnection(),
  deliveryHouseNumber: '2',
  deliveryStreet: 'Kade',
  authorizedSignatory: 'Guus',
  eanCode: '871600000000000001',
}
it('vult alleen ontbrekende bedrijfsgegevens aan en houdt de oude waarden voor herstel', () => {
  const { before, after } = prepareCompanyFill(
    [source, target],
    source,
    false,
    false,
  )
  expect(before).toEqual([target])
  expect(after).toEqual([
    {
      ...target,
      kvkNumber: source.kvkNumber,
      tenaamstelling: source.tenaamstelling,
    },
  ])
})
it('slaat andere bedrijven en afwijkende KVK-nummers over', () => {
  const { after, conflicts } = prepareCompanyFill(
    [
      { ...target, kvkNumber: '12345670' },
      { ...target, tenaamstelling: 'Anders BV' },
    ],
    source,
    true,
    true,
  )
  expect(conflicts).toBe(2)
  expect(after).toEqual([])
})
it('neemt op verzoek het IBAN en factuuradres over zonder het pand of afwijkende adressen te wijzigen', () => {
  const other = {
    ...target,
    id: '2',
    invoiceSameAsDelivery: false,
    invoiceStreet: 'Oud',
    iban: 'eigen',
  }
  const { after } = prepareCompanyFill([target, other], source, true, true)
  expect(after[0]).toMatchObject({
    ...target,
    invoiceSameAsDelivery: false,
    invoiceStreet: 'Teststraat',
    invoiceHouseNumber: '10',
    iban: source.iban,
  })
  expect(after[1]).toMatchObject(other)
})

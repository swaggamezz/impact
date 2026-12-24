import { expect, it } from 'vitest'
import { createDraftConnection, type ConnectionDraft } from '../models/connection'
import { createCsvBlob, createXlsxBlob } from './exportService'
import { extractFromSpreadsheet } from './spreadsheetService'

const full: ConnectionDraft = {
  ...createDraftConnection(),
  tenaamstelling: 'Bakkerij Jansen B.V.',
  kvkNumber: '01234567',
  legalForm: 'BV',
  companyActive: 'active',
  authorizedSignatory: 'J. Jansen',
  authorizedSignatoryRole: 'Directeur',
  iban: 'NL91ABNA0417164300',
  invoiceEmail: 'factuur@voorbeeld.nl',
  vatNumber: 'NL001234567B01',
  contactEmail: 'info@voorbeeld.nl',
  contactPhone: '0201234567',
  website: 'voorbeeld.nl',
  eanCode: '871687110000000019',
  product: 'Elektra',
  gridOperator: 'Liander',
  telemetryCode: 'TC-1',
  telemetryType: 'Slimme meter',
  marketSegment: 'KV',
  meterNumber: '0044120',
  deliveryPostcode: '1012 AB',
  deliveryHouseNumber: '12',
  deliveryHouseNumberAddition: 'bis',
  deliveryStreet: 'Plein 1944',
  deliveryCity: 'Utrecht',
  invoiceSameAsDelivery: false,
  invoicePostcode: '3500 AA',
  invoiceHouseNumber: '77',
  invoiceStreet: 'Postbus',
  invoiceCity: 'Utrecht',
  supplier: 'Eneco',
  department: 'Winkel',
  contractNumber: '000812',
  contractEnd: '2027-12-31',
  annualUsageNormal: '12500',
  annualUsageLow: '3100,5',
  notes: 'Let op; "hoek" = achterom',
}
const technical = ['id', 'createdAt', 'source', 'origin', 'sourceFile', 'status']
const relevant = (item: ConnectionDraft) =>
  Object.fromEntries(
    Object.entries(item).filter(([key, value]) => !technical.includes(key) && value !== '' && value !== undefined),
  )

it.each([
  ['xlsx', createXlsxBlob],
  ['csv', createCsvBlob],
] as const)('leest een eigen %s-export zonder verlies weer in', async (extension, create) => {
  const file = new File([create([full, { ...full, product: 'Gas', eanCode: '871687110000000026' }])], `export.${extension}`)
  const { connections } = await extractFromSpreadsheet(file, { useAi: false })
  expect(connections).toHaveLength(2)
  expect(relevant(connections[0])).toEqual(relevant(full))
})

it('houdt factuuradres gelijk aan levering na opnieuw inlezen', async () => {
  const same = {
    ...createDraftConnection(),
    contactPhone: '+31 20 123 4567',
    deliveryStreet: 'Kade',
    deliveryHouseNumber: '3',
    deliveryPostcode: '1012 AB',
    deliveryCity: 'Amsterdam',
    invoiceSameAsDelivery: true,
  }
  const file = new File([createCsvBlob([same])], 'export.csv')
  const [read] = (await extractFromSpreadsheet(file, { useAi: false })).connections
  expect(read.invoiceSameAsDelivery).toBe(true)
  expect(read.invoiceStreet).toBeUndefined()
  expect(read.contactPhone).toBe('+31 20 123 4567')
})

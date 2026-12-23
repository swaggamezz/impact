import { day, shift } from './energy'
import {
  createDraftConnection,
  type ConnectionDraft as Draft,
} from '../models/connection'
import { isValidEAN, validateConnection } from './validation'
export const missing = (item: Draft) =>
  Object.keys(validateConnection(item)).length
export const eanKey = (item: Draft) =>
  isValidEAN(item.eanCode) ? item.eanCode!.replace(/\s/g, '') : ''
export const address = (item: Draft) =>
  [
    item.deliveryStreet,
    item.deliveryHouseNumber,
    item.deliveryHouseNumberAddition,
  ]
    .filter(Boolean)
    .join(' ') ||
  item.deliveryPostcode ||
  item.tenaamstelling ||
  'Adres ontbreekt'
export function splitDuplicates(items: Draft[], existing: Draft[] = []) {
  const seen = new Set(existing.map(eanKey))
  const unique: Draft[] = [],
    duplicates: Draft[] = []
  for (const item of items) {
    const key = eanKey(item)
    if (key && seen.has(key)) duplicates.push(item)
    else unique.push(item)
    seen.add(key)
  }
  return { unique, duplicates }
}
export function copyLocation(base: Draft) {
  const draft = createDraftConnection()
  for (const key of [
    'tenaamstelling',
    'kvkNumber',
    'legalForm',
    'companyActive',
    'authorizedSignatory',
    'authorizedSignatoryRole',
    'iban',
    'contactEmail',
    'contactPhone',
    'website',
    'invoiceEmail',
    'vatNumber',
    'department',
    'deliveryStreet',
    'deliveryHouseNumber',
    'deliveryHouseNumberAddition',
    'deliveryPostcode',
    'deliveryCity',
    'invoiceSameAsDelivery',
    'invoiceStreet',
    'invoiceHouseNumber',
    'invoiceHouseNumberAddition',
    'invoicePostcode',
    'invoiceCity',
  ] as const) {
    if (base[key] !== undefined) Object.assign(draft, { [key]: base[key] })
  }
  return draft
}
export function startDemo() {
  const records = (['Elektra', 'Gas', 'Warmte', 'Elektra'] as const).map(
    (product, i) => ({
      ...createDraftConnection(),
      product,
      tenaamstelling: 'Voorbeeld Vastgoed B.V.',
      kvkNumber: '00000000',
      iban: 'NL91ABNA0417164300',
      authorizedSignatory: 'Sam Voorbeeld',
      eanCode: i === 1 ? '' : '87160000000000000' + i,
      marketSegment: 'KV',
      telemetryCode: 'DEMO-0' + i,
      deliveryPostcode: i < 2 ? '1000 AA' : '3000 AA',
      deliveryStreet: i < 2 ? 'Parklaan' : 'Kadeweg',
      deliveryHouseNumber: i < 2 ? '14' : String(i + 1),
      deliveryCity: i < 2 ? 'Amsterdam' : 'Rotterdam',
      gridOperator: i < 2 ? 'Liander' : 'Stedin',
      supplier: ['Vattenfall', 'Essent', 'Eneco', 'Greenchoice'][i],
      contractNumber: 'DEMO-2026-0' + i,
      contractEnd: shift(day(), [17, 63, 122, 244][i]),
      annualUsageNormal: ['39500', '7230', '245', '19700'][i],
      annualUsageLow: ['8600', '', '', '5100'][i],
      notes: 'Fictieve voorbeeldgegevens',
    }),
  )
  sessionStorage.setItem('impact.demo.records', JSON.stringify(records))
  sessionStorage.setItem('impact.demo', '1')
  location.replace('/connections')
}
export function exitDemo() {
  for (const key of [
    'impact.demo.records',
    'impact.demo.pending',
    'demo.manual',
    'impact.demo',
  ])
    sessionStorage.removeItem(key)
  location.replace('/')
}

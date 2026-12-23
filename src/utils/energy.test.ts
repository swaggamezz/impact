import { it, expect } from 'vitest'
import { annual, agendaFile, daysTo, quantity, byLocation } from './energy'
import { createDraftConnection } from '../models/connection'
import { buildCsv } from '../services/exportService'
const base = {
  ...createDraftConnection(),
  deliveryStreet: 'Laan',
  deliveryPostcode: '1000 AB',
  deliveryHouseNumber: '5',
  contractEnd: '2028-03-01',
  product: 'Elektra' as const,
  iban: 'NL91ABNA0417164300',
  contractNumber: 'ABC-2026',
}
it('combines Dutch tariff quantities without treating missing readings as zero', () => {
  expect(
    annual({
      ...base,
      annualUsageNormal: '23.000,25',
      annualUsageLow: '1 345',
    }),
  ).toBe(24345.25)
  expect(annual(base)).toBeNull()
  expect(quantity('0')).toBe(0)
  expect(quantity('5,xx')).toBeNull()
})
it('groups products by address and separates additions', () => {
  expect(
    byLocation([
      base,
      { ...base, deliveryPostcode: '1000ab', product: 'Gas' },
      { ...base, deliveryHouseNumberAddition: 'a' },
    ]),
  ).toHaveLength(2)
})
it('recognizes invalid dates and schedules at most 30 days before the end', () => {
  expect(daysTo('2026-02-29')).toBeNull()
  expect(daysTo('2028-03-01', '2028-02-28')).toBe(2)
  const content = agendaFile(
    [base, { ...base, contractEnd: '2026-02-02' }],
    '2028-01-01',
  )
  expect(content).toContain('DTSTART;VALUE=DATE:20280131')
  expect(content).not.toContain(base.iban)
  expect(content.match(/BEGIN:VEVENT/g)).toHaveLength(1)
  expect(agendaFile([base], '2028-02-28')).toContain(
    'DTSTART;VALUE=DATE:20280228',
  )
})
it('exports usage units and contract data', () => {
  const csv = buildCsv([base])
  for (const text of ['kWh', 'ABC-2026', '2028-03-01'])
    expect(csv).toContain(text)
})

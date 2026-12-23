import { describe, expect, it } from 'vitest'
import { normalizeDate, normalizeUsage } from './normalize'

describe('normalizeDate', () => {
  it.each([
    ['31-12-2027', '2027-12-31'],
    ['1 maart 2027', '2027-03-01'],
    ['15 mrt. 2027', '2027-03-15'],
    ['2027-12-31', '2027-12-31'],
    ['46752', '2027-12-31'],
    ['31-02-2027', '31-02-2027'],
    ['onbepaald', 'onbepaald'],
  ])('%s', (input, output) => expect(normalizeDate(input)).toBe(output))
})

describe('normalizeUsage', () => {
  it.each([
    ['8.412 kWh', '8412'],
    ['1,5 MWh', '1500'],
    ['2.310 m³', '2310'],
    ['1234.5', '1234,5'],
    ['12500 kWh per jaar', '12500'],
    ['circa 500', 'circa 500'],
  ])('%s', (input, output) => expect(normalizeUsage(input)).toBe(output))
})

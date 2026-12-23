import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { matchLabelToField } from './extractorService'
import { extractFromSpreadsheet } from './spreadsheetService'

const EAN = '871687000000010008'
const workbook = (sheets: Record<string, unknown[][]>) => {
  const book = XLSX.utils.book_new()
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name)
  }
  return new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'lijst.xlsx')
}

describe('kolomnamen', () => {
  it.each([
    ['Factuur postcode', 'invoicePostcode'],
    ['Meter nr', 'meterNumber'],
    ['EAN-code', 'eanCode'],
    ['Postcode', 'deliveryPostcode'],
    ['ID', null],
  ])('%s', (label, field) => expect(matchLabelToField(label)).toBe(field))
})

describe('extractFromSpreadsheet', () => {
  it('leest alle tabbladen, ook met een titel boven de koppen', async () => {
    const { connections } = await extractFromSpreadsheet(
      workbook({
        Een: [['Overzicht 2026'], [], ['EAN', 'Adres'], [EAN, 'Dorpsstraat 12 A, 1234 AB Utrecht']],
        Twee: [['EAN', 'Straat', 'Huisnummer'], ['871687000000020007', 'Kerkweg', 5]],
      }),
      { useAi: false },
    )
    expect(connections).toHaveLength(2)
    expect(connections[0]).toMatchObject({
      eanCode: EAN,
      deliveryStreet: 'Dorpsstraat',
      deliveryHouseNumber: '12',
      deliveryPostcode: '1234 AB',
      deliveryCity: 'Utrecht',
    })
    expect(connections[1].deliveryHouseNumber).toBe('5')
  })
  it('neemt een afgeronde EAN niet over maar waarschuwt', async () => {
    const { connections, warnings } = await extractFromSpreadsheet(
      workbook({ Een: [['EAN', 'Straat'], [Number(EAN), 'Kerkweg 1']] }),
      { useAi: false },
    )
    expect(connections[0].eanCode).toBeFalsy()
    expect(warnings.join()).toContain('als getal')
  })
})

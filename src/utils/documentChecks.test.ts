import { expect, it } from 'vitest'
import { createDraftConnection, type ConnectionDraft } from '../models/connection'
import { checkAgainstDocument } from './documentChecks'
import { layoutText } from './pdfText'

const item = (values: Partial<ConnectionDraft>) => ({ ...createDraftConnection(), ...values })
const text = (str: string, x: number, y: number, rotated = false) => ({
  str,
  transform: rotated ? [0, 9, -9, 0, -y, x] : [9, 0, 0, 9, x, y],
  width: str.length * 5,
  height: 9,
  hasEOL: false,
})

it.each([false, true])('plakt een EAN over twee regels aan elkaar (gedraaid: %s)', (rotated) => {
  const result = layoutText([
    text('Dorpsstraat 9', 20, 100, rotated),
    text('871687110', 200, 100, rotated),
    text('Enexis', 300, 100, rotated),
    text('5721 DD', 20, 90, rotated),
    text('000000012', 200, 90, rotated),
  ])
  expect(result).toContain('Dorpsstraat 9  871687110000000012  Enexis')
  expect(result.split('871687110000000012')[1]).not.toContain('000000012')
})

it('plakt cijfers die samen geen EAN zijn niet aan elkaar', () => {
  expect(layoutText([text('871687110', 200, 100), text('000000018', 200, 90)])).toBe('871687110\n000000018')
})

it('vervangt het IBAN van de leverancier door dat van de klant', () => {
  const document =
    'IBAN NL91ABNA0417164300  Factuurdatum 14 november\nWij incasseren van rekening NL20INGB0001234567 ten name van De Linde'
  const [result] = checkAgainstDocument([item({ iban: 'NL91ABNA0417164300' })], document)
  expect(result.iban).toBe('NL20INGB0001234567')
  expect(result.uncertainFields).toContain('iban')
  const [good] = checkAgainstDocument([item({ iban: 'NL20INGB0001234567' })], document)
  expect(good.uncertainFields ?? []).not.toContain('iban')
})

it('zet een verschoven rij terug bij het adres van zijn eigen groep', () => {
  const eans = ['871687110000000012', '871687110000000029', '871687110000000036', '871687110000000043', '871687110000000050']
  const document = [
    'Object: Laan 4, 7411 AB Deventer', eans[0], eans[1],
    'Object: Plein 19, 8011 CD Zwolle', eans[2], eans[3],
    'Object: Hof 88, 7511 EF Enschede', eans[4],
  ].join('\n')
  const at = (eanCode: string, deliveryStreet: string, deliveryPostcode: string) =>
    item({ eanCode, deliveryStreet, deliveryPostcode })
  const result = checkAgainstDocument(
    [
      at(eans[0], 'Laan', '7411 AB'), at(eans[1], 'Laan', '7411 AB'), at(eans[2], 'Plein', '8011 CD'),
      at(eans[3], 'Hof', '7511 EF'), at(eans[4], 'Hof', '7511 EF'),
    ],
    document,
  )
  expect(result.map(({ deliveryStreet }) => deliveryStreet)).toEqual(['Laan', 'Laan', 'Plein', 'Plein', 'Hof'])
  expect(result[3].uncertainFields).toContain('deliveryStreet')
  expect(result[4].uncertainFields ?? []).toEqual([])
})

it('neemt naam en KvK over uit de rij van de EAN', () => {
  const document =
    'Delta Groep\nDelta Vastgoed B.V. 30112233 871687110000000012 E Liander N.V.\nDelta Horeca B.V. 30445566 871687110000000029 G'
  const [first, second] = checkAgainstDocument(
    ['871687110000000012', '871687110000000029'].map((eanCode) =>
      item({ eanCode, tenaamstelling: 'Delta Vastgoed B.V.', kvkNumber: '30112233' }),
    ),
    document,
  )
  expect(first.uncertainFields ?? []).toEqual([])
  expect(second).toMatchObject({ tenaamstelling: 'Delta Horeca B.V.', kvkNumber: '30445566' })
  expect(second.uncertainFields).toContain('tenaamstelling')
})

it('kiest het KvK-nummer van de klant als dat van de leverancier er ook staat', () => {
  const document = 'NoordStroom N.V. KvK 02099887  BTW NL801234567B01\nKvK-nummer klant: 08155667'
  const [result] = checkAgainstDocument([item({ kvkNumber: '02099887' })], document)
  expect(result.kvkNumber).toBe('08155667')
  expect(result.uncertainFields).toContain('kvkNumber')
})

it('vult weggelaten postcodeletters aan uit de tekst', () => {
  const document = 'Strandweg 18a, 2042 JA Zandvoort\nHaltestraat 60, 2042 LN Zandvoort\nBerchem 2600'
  const [first, second, belgian] = checkAgainstDocument(
    [
      item({ deliveryStreet: 'Strandweg', deliveryHouseNumber: '18', deliveryPostcode: '2042', deliveryCity: 'JA Zandvoort' }),
      item({ deliveryStreet: 'Onbekend', deliveryPostcode: '2042' }),
      item({ deliveryPostcode: '2600' }),
    ],
    document,
  )
  expect(first).toMatchObject({ deliveryPostcode: '2042 JA', deliveryCity: 'Zandvoort' })
  expect(second.uncertainFields).toContain('deliveryPostcode')
  expect(belgian.uncertainFields ?? []).toEqual([])
})

it('laat het enige IBAN in een contract met rust, maar op een factuur niet', () => {
  const values = { iban: 'NL91ABNA0417164300', tenaamstelling: 'Zon Energie B.V.', supplier: 'Zon Energie B.V.' }
  const [contract] = checkAgainstDocument([item(values)], 'Contract\nIBAN NL91ABNA0417164300')
  expect(contract.uncertainFields ?? []).toEqual([])
  expect(contract.supplier).toBeUndefined()
  const [invoice] = checkAgainstDocument([item(values)], 'Factuurnummer 12\nIBAN NL91ABNA0417164300')
  expect(invoice.uncertainFields).toEqual(['iban'])
})

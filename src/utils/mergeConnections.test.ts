import { describe, expect, it } from 'vitest'
import { createDraftConnection } from '../models/connection'
import { fillFromKvk } from '../services/kvkMapping'
import { applyFieldChange } from './editConnection'
import { mergeByEan } from './mergeConnections'

const make = (data: object) => ({ ...createDraftConnection('OCR_PDF'), ...data })
const EAN = '871687000000010008'

describe('mergeByEan', () => {
  it('vult lege velden aan en bewaart beide bronnen', () => {
    const { connections, mergedCount } = mergeByEan([
      make({ eanCode: EAN, iban: '', product: 'Onbekend', origin: 'a.pdf' }),
      make({ eanCode: EAN, iban: 'NL91ABNA0417164300', product: 'Gas', origin: 'b.pdf' }),
    ])
    expect(mergedCount).toBe(1)
    expect(connections[0]).toMatchObject({
      iban: 'NL91ABNA0417164300',
      product: 'Gas',
      origin: 'a.pdf; b.pdf',
    })
  })
  it('meldt verschillen in plaats van stil te kiezen', () => {
    const [merged] = mergeByEan([
      make({ eanCode: EAN, deliveryStreet: 'Kerkweg', deliveryHouseNumber: '1' }),
      make({ eanCode: EAN, deliveryStreet: 'Dorpsweg', deliveryHouseNumber: '2' }),
    ]).connections
    expect(merged.deliveryStreet).toBe('Kerkweg')
    expect(merged.deliveryHouseNumber).toBe('1')
    expect(merged.notes).toContain('Dorpsweg')
    expect(merged.uncertainFields).toContain('deliveryStreet')
  })
  it('laat aansluitingen zonder EAN los staan', () => {
    expect(mergeByEan([make({}), make({})]).connections).toHaveLength(2)
  })
})

describe('bewerken', () => {
  it('KvK overschrijft geen gegevens uit het document', () => {
    const result = fillFromKvk(make({ tenaamstelling: 'Van de factuur' }), {
      tenaamstelling: 'Uit register',
      legalForm: 'BV',
    })
    expect(result).toMatchObject({ tenaamstelling: 'Van de factuur', legalForm: 'BV' })
  })
  it('een handmatige wijziging is niet meer onzeker', () => {
    const result = applyFieldChange(
      make({ uncertainFields: ['iban', 'deliveryPostcode'] }),
      'deliveryPostcode',
      '1234 ab',
    )
    expect(result.deliveryPostcode).toBe('1234 AB')
    expect(result.uncertainFields).toEqual(['iban'])
  })
})

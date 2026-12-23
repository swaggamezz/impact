import { describe, expect, it } from 'vitest'
import { findEanCodes, findReliableEanCodes, hasValidEanChecksum } from './ean'

const A = '871687000000010008'
const B = '871687000000020007'

describe('ean', () => {
  it('controleert het controlecijfer', () => {
    expect(hasValidEanChecksum(A)).toBe(true)
    expect(hasValidEanChecksum('871687000000010009')).toBe(false)
    expect(hasValidEanChecksum('111111111111111111')).toBe(false)
  })
  it('plakt huisnummers en regels niet aan een EAN', () => {
    expect(findEanCodes(`12\n${A}\n14\n${B}`)).toEqual([A, B])
    expect(findEanCodes(`Huisnr 12 ${A} 3500`)).toEqual([A])
  })
  it('leest een EAN met spaties', () => {
    expect(findReliableEanCodes('EAN 8716 8700 0000 0100 08')).toEqual([A])
  })
  it('knipt geen EAN uit een langer nummer', () => {
    expect(findEanCodes(`1${A}`)).toEqual([])
  })
})

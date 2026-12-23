import { describe, expect, it } from 'vitest'
import { createDraftConnection } from '../models/connection'
import { buildKvkPatch } from '../services/kvkMapping'
import { copyLocation, splitDuplicates, missing } from './dossier'
import {
  buildCsv,
  createXlsxBlob,
  createPdfBlob,
} from '../services/exportService'
import * as XLSX from 'xlsx'
const connection = {
  ...createDraftConnection('OCR_PDF'),
  deliveryStreet: 'Teststraat',
  deliveryHouseNumber: '5',
  invoiceHouseNumberAddition: 'oud',
  sourceFile: 'pand.pdf',
  eanCode: '871600000000000001',
  meterNumber: 'meter',
  telemetryCode: 'E17',
  tenaamstelling: 'Test',
  notes: '"controle"',
}
describe('Energiedossier', () => {
  it('herkent dubbele EANs met spaties en bewaart incomplete regels', () => {
    const empty = createDraftConnection()
    const result = splitDuplicates(
      [
        { ...connection, eanCode: '8716 00000000000001' },
        empty,
        createDraftConnection(),
      ],
      [connection],
    )
    expect(result.duplicates).toHaveLength(1)
    expect(result.unique).toHaveLength(2)
  })
  it('kopieert bedrijfsgegevens en locatie zonder meter of bronbestand', () => {
    const copy = copyLocation(connection)
    expect(copy.id).not.toEqual(connection.id)
    expect(copy.deliveryStreet).toBe('Teststraat')
    expect(copy.tenaamstelling).toBe('Test')
    expect(copy.eanCode).toBeUndefined()
    expect(copy.sourceFile).toBeUndefined()
    expect(copy.meterNumber).toBeUndefined()
    expect(copy.telemetryCode).toBe('ONBEKEND')
    expect(missing(copy)).toBeGreaterThan(0)
  })
  it('past alleen facturatie en bedrijfsgegevens aan bij KVK', () => {
    const patch = buildKvkPatch({
      kvkNumber: '69599076',
      legalName: 'Test VOF Guus',
      postalAddress: {
        street: 'Postbus',
        houseNumber: '12491',
        postcode: '1100AL',
        city: 'Amsterdam',
      },
      signatories: [],
    })
    expect({ ...connection, ...patch }).toMatchObject({
      deliveryStreet: 'Teststraat',
      invoiceStreet: 'Postbus',
      invoiceSameAsDelivery: false,
      invoiceHouseNumberAddition: '',
      eanCode: connection.eanCode,
    })
    expect(patch.authorizedSignatory).toBeUndefined()
    expect(
      buildKvkPatch({
        legalName: 'Test',
        kvkNumber: '00000000',
        signatories: [],
      }),
    ).not.toHaveProperty('invoiceSameAsDelivery')
  })
  it('bewaart de bron en volledige EAN in Excel, CSV en PDF', async () => {
    const csv = buildCsv([connection])
    expect(csv).toContain('"""controle"""')
    const sheet = XLSX.read(await createXlsxBlob([connection]).arrayBuffer())
      .Sheets.Aansluitingen
    const [row] = XLSX.utils.sheet_to_json(sheet)
    expect(row).toMatchObject({
      'EAN code': connection.eanCode,
      Bestandsnaam: connection.sourceFile,
    })
    const pdf = await createPdfBlob([connection]).text()
    expect(pdf).toContain(connection.eanCode)
    expect(pdf).toContain('pand.pdf')
  })
})

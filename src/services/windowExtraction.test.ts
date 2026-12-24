import { afterEach, describe, expect, it, vi } from 'vitest'
import { hasValidEanChecksum } from '../utils/ean'
import { buildWindows, extractInWindows, splitText } from './windowExtraction'

const ean = (index: number) => {
  const base = `871687${String(index).padStart(11, '0')}`
  return Array.from({ length: 10 }, (_, digit) => base + digit).find(hasValidEanChecksum)!
}
type Body = { text: string; hint: string; images: string[] }
const mockAi = (answer: (body: Body, call: number) => object) => {
  let call = 0
  const mock = vi.fn(async (_url: string, init: RequestInit) => {
    const event = answer(JSON.parse(String(init.body)) as Body, (call += 1))
    return new Response(`{"type":"ping"}\n${JSON.stringify(event)}\n`)
  })
  vi.stubGlobal('fetch', mock)
  return mock
}
const result = (data: object) => ({ type: 'result', data })
const options = { source: 'OCR_PDF' as const, fileName: 'a.pdf' }
const eansIn = (text: string) => [...new Set(text.match(/\d{18}/g) ?? [])]

afterEach(() => vi.unstubAllGlobals())

describe('extractInWindows', () => {
  it('leest 20 pagina’s in delen en past klantgegevens van pagina 1 overal toe', async () => {
    const pages = Array.from({ length: 20 }, (_, index) => ({
      page: index + 1,
      text: `${index ? '' : 'Klant: Bakker BV\n'}EAN ${ean(index)}\n${'x'.repeat(2000)}`,
    }))
    const mock = mockAi(({ text }) =>
      result({
        customer: text.includes('Bakker') ? { tenaamstelling: 'Bakker BV', kvkNumber: 12345678 } : {},
        connections: eansIn(text).map((eanCode) => ({ eanCode })),
      }),
    )
    const { connections, warnings } = await extractInWindows(pages, options)
    expect(mock).toHaveBeenCalledTimes(10)
    expect(connections).toHaveLength(20)
    expect(connections.every((item) => item.kvkNumber === '12345678')).toBe(true)
    expect(warnings).toEqual([])
  })

  it('vraagt een gemiste EAN na en meldt hem als hij blijft ontbreken', async () => {
    const text = `EAN ${ean(1)}\nEAN ${ean(2)}\nEAN ${ean(3)}`
    mockAi(({ hint }) => result({ connections: [{ eanCode: hint.includes('ontbraken') ? ean(2) : ean(1) }] }))
    const { connections, warnings } = await extractInWindows([{ page: 1, text }], options)
    expect(connections.map((item) => item.eanCode)).toEqual([ean(1), ean(2)])
    expect(warnings.join()).toContain(ean(3))
  })

  it('herstelt een verschreven EAN met de tekst, zonder dubbele aansluiting', async () => {
    const typo = `${ean(1).slice(0, 8)}0${ean(1).slice(8)}`
    const mock = mockAi(() => result({ customer: { tenaamstelling: 'Bakker BV' }, connections: [{ eanCode: typo }, { eanCode: ean(200) }] }))
    const text = `EAN ${ean(1)}\nEAN ${ean(200)}`
    const { connections } = await extractInWindows([{ page: 1, text }], options)
    expect(connections.map((item) => item.eanCode)).toEqual([ean(1), ean(200)])
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it('vraagt de klantnaam na als die ontbreekt', async () => {
    const mock = mockAi(({ hint }) =>
      result(
        hint.includes('klantnaam ontbrak')
          ? { customer: { tenaamstelling: 'Peters B.V.' }, connections: [] }
          : { customer: { kvkNumber: '24312345' }, connections: [{ eanCode: ean(1) }] },
      ),
    )
    const text = `Klant: Peters B.V., KvK 24312345\nEAN ${ean(1)}`
    const { connections } = await extractInWindows([{ page: 1, text }], options)
    expect(connections).toHaveLength(1)
    expect(connections[0]).toMatchObject({ tenaamstelling: 'Peters B.V.', kvkNumber: '24312345' })
    expect(mock).toHaveBeenCalledTimes(2)
  })
  it('knipt een deel op als het te groot is', async () => {
    const text = Array.from({ length: 60 }, (_, index) => `rij EAN ${ean(index)}`).join('\n')
    mockAi((body) =>
      body.text.length > 1200
        ? { type: 'error', code: 'too_long', error: 'x', retryable: false }
        : result({ connections: eansIn(body.text).map((eanCode) => ({ eanCode })) }),
    )
    const { connections } = await extractInWindows([{ page: 1, text }], options)
    expect(connections).toHaveLength(60)
  })

  it('leest een foute EAN op een scan opnieuw en laat hem gemarkeerd', async () => {
    const wrong = `${ean(1).slice(0, 17)}${(Number(ean(1)[17]) + 1) % 10}`
    mockAi(({ hint }) => result({ connections: [{ eanCode: hint.includes('cijfer voor cijfer') ? ean(1) : wrong }] }))
    const { connections } = await extractInWindows([{ page: 1, image: () => ['data:'] }], options)
    expect(connections[0].eanCode).toBe(ean(1))
    expect(connections[0].uncertainFields).toContain('eanCode')
  })

  it('markeert op een scan wat bij de tweede lezing anders is', async () => {
    mockAi(({ hint }) =>
      result({
        connections: hint.includes('cijfer voor cijfer')
          ? [{ eanCode: ean(1), deliveryCity: 'Goes' }]
          : [{ eanCode: ean(1), deliveryCity: 'Goirle' }, { eanCode: ean(2) }],
      }),
    )
    const { connections } = await extractInWindows([{ page: 1, image: () => ['data:'] }], options)
    expect(connections[0].uncertainFields).toEqual(['deliveryCity'])
    expect(connections[1].uncertainFields).toEqual(['eanCode'])
  })
})

it('slaat pagina’s zonder gegevens over en herhaalt kopregels bij lange tekst', () => {
  expect(buildWindows([{ page: 1, text: 'Algemene voorwaarden van toepassing.' }])).toEqual([])
  const parts = splitText(`KOP\n${'regel met tekst\n'.repeat(200)}`, 1000)
  expect(parts.length).toBeGreaterThan(2)
  expect(parts.every((part) => part.startsWith('KOP') && part.length < 1300)).toBe(true)
})

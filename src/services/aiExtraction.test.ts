import { afterEach, describe, expect, it, vi } from 'vitest'
import { hasValidEanChecksum } from '../utils/ean'
import { extractWithAi } from './aiExtraction'

const ean = (index: number) => {
  const base = `871687${String(index).padStart(11, '0')}`
  return Array.from({ length: 10 }, (_, digit) => base + digit).find(hasValidEanChecksum)!
}
const raw = (eanCode: string) => ({ eanCode, product: 'Elektra', page: 1 })

const mockAi = (answer: (items: string[]) => object) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { items?: Array<{ eanCode: string }> }
      const data = answer((body.items ?? []).map((item) => item.eanCode))
      return new Response(`{"type":"ping"}\n${JSON.stringify({ type: 'result', data })}\n`)
    }),
  )
const options = { source: 'OCR_PDF' as const, fileName: 'a.pdf' }

afterEach(() => vi.unstubAllGlobals())

describe('extractWithAi', () => {
  it('haalt alle 40 aansluitingen op, elk met een eigen id', async () => {
    const all = Array.from({ length: 40 }, (_, index) => ean(index))
    mockAi((items) =>
      items.length
        ? { inventory: [], connections: items.map(raw) }
        : {
            inventory: all.map((eanCode) => ({ eanCode, label: '', page: 1 })),
            connections: all.slice(0, 8).map(raw),
          },
    )
    const { connections, warnings } = await extractWithAi({ pageTexts: [all.join('\n')] }, options)
    expect(new Set(connections.map((item) => item.eanCode))).toEqual(new Set(all))
    expect(new Set(connections.map((item) => item.id)).size).toBe(40)
    expect(warnings).toEqual([])
  })

  it('leest een EAN die niet in de tekst staat opnieuw', async () => {
    const good = ean(1)
    const wrong = `${good.slice(0, 8)}9${good.slice(9)}`
    mockAi((items) => ({ inventory: [], connections: [raw(items.length ? good : wrong)] }))
    const { connections } = await extractWithAi({ pageTexts: [`EAN ${good}`] }, options)
    expect(connections).toHaveLength(1)
    expect(connections[0].eanCode).toBe(good)
    expect(connections[0].uncertainFields ?? []).toEqual([])
  })

  it('verzint geen aansluiting van een los nummer, maar meldt het', async () => {
    mockAi((items) => ({ inventory: [], connections: items.length ? [] : [raw(ean(1))] }))
    const { connections, warnings } = await extractWithAi(
      { pageTexts: [`${ean(1)}\n${ean(2)}`] },
      options,
    )
    expect(connections).toHaveLength(1)
    expect(warnings.join()).toContain(ean(2))
  })
})

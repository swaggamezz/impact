import type { ConnectionDraft } from '../models/connection'
import { findReliableEanCodes, hasValidEanChecksum } from '../utils/ean'
import { mergeByEan } from '../utils/mergeConnections'
import {
  CUSTOMER_FIELDS,
  DELIVERY_FIELDS,
  compact,
  isRecord,
  records,
  requestExtraction,
  str,
  toConnection,
  verifyAgainstText,
  type AiOptions,
  type RawRecord,
} from './aiExtraction'
import { ApiError } from './apiClient'

/** Een pagina met tekstlaag, of een scan die pas getekend wordt als hij aan de beurt is. */
export type SourcePage = { page: number; text?: string; image?: (zoom: boolean) => string[] | Promise<string[]> }
type Window = SourcePage[]

// Ruim 2000 tokens tekst per verzoek; de rest van het minuutbudget is voor uitleg en antwoord.
const WINDOW_CHARS = 5500
const HEADER_LINES = 12
const RELEVANT = /\d{8}|\d{4}\s?[A-Z]{2}\b|\bEAN\b|meter|IBAN|KVK|kWh|m[3³]\b|adres|klant|contractant|tenaamstelling/i

const toDataUrl = (canvas: HTMLCanvasElement, maxLength: number) => {
  for (const quality of [0.9, 0.75, 0.55]) {
    const url = canvas.toDataURL('image/jpeg', quality)
    if (url.length < maxLength) return url
  }
  return canvas.toDataURL('image/jpeg', 0.35)
}

/** De hele pagina, of met zoom de boven- en onderhelft met een beetje overlap. */
export const canvasToImages = (canvas: HTMLCanvasElement, zoom: boolean): string[] => {
  if (!zoom) return [toDataUrl(canvas, 3_800_000)]
  const height = Math.ceil(canvas.height * 0.55)
  return [0, canvas.height - height].map((top) => {
    const half = document.createElement('canvas')
    half.width = canvas.width
    half.height = height
    half.getContext('2d')?.drawImage(canvas, 0, -top)
    return toDataUrl(half, 1_900_000)
  })
}

/** Knipt lange tekst op regeleinden; elk vervolgdeel krijgt de kopregels mee. */
export const splitText = (text: string, limit = WINDOW_CHARS): string[] => {
  if (text.length <= limit) return [text]
  const lines = text.split('\n')
  const header = lines.slice(0, HEADER_LINES).join('\n').slice(0, limit / 4)
  const chunks: string[] = []
  let current = ''
  for (const line of lines) {
    if (current && current.length + line.length > limit) {
      chunks.push(current)
      current = `${header}\n[...]\n`
    }
    current += `${line}\n`
  }
  chunks.push(current)
  return chunks
}

export const buildWindows = (pages: SourcePage[]): Window[] => {
  const windows: Window[] = []
  let current: Window = []
  let size = 0
  const flush = () => {
    if (current.length > 0) windows.push(current)
    current = []
    size = 0
  }
  for (const page of pages) {
    if (page.image) {
      flush()
      windows.push([page])
      continue
    }
    // Pagina's met alleen voorwaarden kosten limiet en leveren niets op.
    if (!page.text || !RELEVANT.test(page.text)) continue
    for (const text of splitText(page.text)) {
      if (size + text.length > WINDOW_CHARS) flush()
      current.push({ page: page.page, text })
      size += text.length
    }
  }
  flush()
  return windows
}

const textOf = (window: Window) => window.map((page) => page.text ?? '').join('\n')

// Alle bestanden delen één minuutlimiet, dus verzoeken gaan achter elkaar.
let queue: Promise<unknown> = Promise.resolve()
const enqueue = <T>(action: () => Promise<T>): Promise<T> => {
  const result = queue.then(action, action)
  queue = result.catch(() => undefined)
  return result
}

// Dit model geeft soms getallen in plaats van tekst terug.
const asText = (record: RawRecord): RawRecord =>
  Object.fromEntries(
    Object.entries(record).map(([key, value]) => {
      if (key === 'page') return [key, Number(value) || 0]
      return [key, typeof value === 'number' ? String(value) : value]
    }),
  )

const halve = (window: Window): Window[] | null => {
  if (window.length > 1) {
    const middle = Math.ceil(window.length / 2)
    return [window.slice(0, middle), window.slice(middle)]
  }
  const { page, text } = window[0]
  if (!text || text.length < 800) return null
  const parts = splitText(text, Math.ceil(text.length * 0.6))
  // Eén lange regel is niet te knippen; dan niet eindeloos doorgaan.
  if (parts.some((part) => part.length >= text.length)) return null
  return parts.map((part) => [{ page, text: part }])
}

const readWindow = async (
  window: Window,
  options: AiOptions,
  hint = '',
  zoom = false,
): Promise<RawRecord[]> => {
  const images = window[0].image ? await window[0].image(zoom) : []
  const text = window
    .filter((page) => page.text)
    .map((page) => (page.page ? `=== Pagina ${page.page} ===\n${page.text}` : page.text))
    .join('\n')
  try {
    const data = await enqueue(() => {
      options.signal?.throwIfAborted()
      return requestExtraction(
        {
          mode: 'document',
          text,
          images,
          hint: [
            images.length > 0 &&
              `Dit is pagina ${window[0].page} van het document${
                images.length > 1 ? ', in twee helften die elkaar iets overlappen' : ''
              }.`,
            hint,
          ]
            .filter(Boolean)
            .join(' '),
        },
        options.signal,
      )
    })
    return [
      {
        ...data,
        customer: isRecord(data.customer) ? asText(data.customer) : {},
        connections: records(data.connections).map(asText),
      },
    ]
  } catch (error) {
    const parts = error instanceof ApiError && error.code === 'too_long' ? halve(window) : null
    if (!parts) throw error
    const results: RawRecord[] = []
    for (const part of parts) results.push(...(await readWindow(part, options, hint)))
    return results
  }
}

const editDistance = (a: string, b: string) => {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]
}

/**
 * Het model verschrijft zich soms bij lange cijferreeksen. Staat er precies één
 * nog niet gebruikte EAN in de tekst die er vrijwel gelijk aan is, dan is het die.
 */
const repairEans = (connections: RawRecord[], textEans: string[]) => {
  const eanOf = (raw: RawRecord) => str(raw.eanCode).replace(/\D/g, '')
  const free = new Set(textEans)
  for (const raw of connections) free.delete(eanOf(raw))
  for (const raw of connections) {
    const ean = eanOf(raw)
    if (!ean || textEans.includes(ean) || hasValidEanChecksum(ean)) continue
    const [best, second] = [...free]
      .map((candidate) => ({ candidate, distance: editDistance(ean, candidate) }))
      .sort((a, b) => a.distance - b.distance)
    if (!best || best.distance > 2 || second?.distance === best.distance) continue
    raw.eanCode = best.candidate
    free.delete(best.candidate)
  }
}

/** Voor een AI met kleine limieten: leest het document in stukken en voegt die samen. */
export const extractInWindows = async (
  pages: SourcePage[],
  options: AiOptions,
): Promise<{ connections: ConnectionDraft[]; warnings: string[] }> => {
  const windows = buildWindows(pages)
  const answers: Array<{ data: RawRecord; window: Window }> = []
  const warnings: string[] = []
  const collect = async (window: Window, hint?: string) => {
    const eans = findReliableEanCodes(textOf(window))
    const list = eans.length ? `EAN-codes in dit deel, neem ze exact zo over: ${eans.join(', ')}.` : ''
    for (const data of await readWindow(window, options, hint ?? list)) {
      repairEans(records(data.connections), eans)
      answers.push({ data, window })
    }
  }

  for (const [index, window] of windows.entries()) {
    options.onProgress?.(
      (0.9 * index) / windows.length,
      windows.length > 1 ? `Deel ${index + 1} van ${windows.length} lezen` : 'AI leest het document',
    )
    await collect(window)
  }

  const foundEans = () =>
    new Set(answers.flatMap(({ data }) => records(data.connections).map((raw) => compact(str(raw.eanCode)))))

  // Tweede ronde: wat in de tekst staat maar ontbreekt, of bij een scan niet kan kloppen.
  options.onProgress?.(0.9, 'EAN-codes controleren')
  for (const window of windows) {
    const found = foundEans()
    if (window[0].image) {
      const own = answers.filter((answer) => answer.window === window)
      const wrong = own
        .flatMap(({ data }) => records(data.connections))
        .filter((raw) => str(raw.eanCode) && !hasValidEanChecksum(compact(str(raw.eanCode))))
      if (wrong.length === 0) continue
      const retries = await readWindow(
        window,
        options,
        'De EAN-codes zijn eerder verkeerd gelezen: elke code heeft precies 18 cijfers. Lees ze cijfer voor cijfer en tel ze na.',
        true,
      )
      const fresh = retries
        .flatMap((data) => records(data.connections))
        .map((raw) => compact(str(raw.eanCode)))
        .filter((ean) => hasValidEanChecksum(ean) && !found.has(ean))
      repairEans(wrong, [...new Set(fresh)])
      // Op een scan is er geen tekst om mee te vergelijken, dus een mens moet dit nakijken.
      for (const raw of wrong) {
        raw.uncertainFields = [...(Array.isArray(raw.uncertainFields) ? raw.uncertainFields : []), 'eanCode']
      }
      continue
    }
    const missing = findReliableEanCodes(textOf(window)).filter((ean) => !found.has(ean))
    if (missing.length === 0) continue
    await collect(
      window,
      `Deze EAN-codes staan in de tekst maar ontbraken in je vorige antwoord: ${missing.slice(0, 20).join(', ')}. Geef alleen deze aansluitingen. Sla een code over als het geen aansluiting van de klant is.`,
    )
  }

  // Klantgegevens staan vaak alleen op de eerste pagina en gelden voor het hele document.
  const customers = answers.map(({ data }) => data.customer as RawRecord)
  const main: RawRecord = {}
  for (const customer of customers) {
    const name = str(customer.tenaamstelling)
    if (name && str(main.tenaamstelling) && compact(name) !== compact(str(main.tenaamstelling))) continue
    for (const field of CUSTOMER_FIELDS) if (!str(main[field])) main[field] = customer[field]
    main.uncertainFields = [
      ...(Array.isArray(main.uncertainFields) ? main.uncertainFields : []),
      ...(Array.isArray(customer.uncertainFields) ? customer.uncertainFields : []),
    ]
  }

  const connections = mergeByEan(
    answers.flatMap(({ data, window }, index) => {
      if (str(data.warning)) warnings.push(str(data.warning))
      const own = customers[index]
      const otherParty =
        str(own.tenaamstelling) && compact(str(own.tenaamstelling)) !== compact(str(main.tenaamstelling))
      const sourceText = window[0].image ? '' : compact(textOf(window).replace(/<[^>]+>/g, ' '))
      return records(data.connections)
        .map((raw) => {
          const page = window.some((item) => item.page === raw.page) ? raw.page : window[0].page
          return toConnection({ ...raw, page }, otherParty ? own : main, options)
        })
        .filter((item) => item.eanCode || item.meterNumber || DELIVERY_FIELDS.some((field) => item[field]))
        .map((item) => {
          const checked = verifyAgainstText(item, sourceText)
          const ean = checked.eanCode ?? ''
          return ean && !hasValidEanChecksum(ean) && !sourceText.includes(ean)
            ? { ...checked, uncertainFields: [...new Set([...(checked.uncertainFields ?? []), 'eanCode'])] }
            : checked
        })
    }),
  ).connections

  const final = new Set(connections.map((item) => item.eanCode))
  const missing = [...new Set(findReliableEanCodes(windows.map(textOf).join('\n')))].filter(
    (ean) => !final.has(ean),
  )
  if (missing.length > 0) {
    warnings.push(
      `Controleer of deze EAN-codes ook een aansluiting zijn: ${missing.slice(0, 10).join(', ')}${
        missing.length > 10 ? ` en ${missing.length - 10} meer` : ''
      }.`,
    )
  }
  options.onProgress?.(1, 'Klaar')
  return { connections, warnings: [...new Set(warnings)] }
}

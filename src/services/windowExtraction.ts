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

const SCAN_HINT =
  'Lees elke EAN-code cijfer voor cijfer; elke code heeft precies 18 cijfers. Is een cel leeg, dan is er geen EAN en dus geen aansluiting.'
const COMPARED_FIELDS = [
  ...DELIVERY_FIELDS, 'product', 'gridOperator', 'meterNumber', 'contractEnd', 'annualUsageNormal', 'annualUsageLow',
] as const

const eanOf = (raw: RawRecord) => str(raw.eanCode).replace(/\D/g, '')
const markUncertain = (raw: RawRecord, fields: readonly string[]) => {
  const current = Array.isArray(raw.uncertainFields) ? raw.uncertainFields : []
  raw.uncertainFields = [...new Set([...current, ...fields])]
}

/** Stroom en gas hebben nooit dezelfde meter; dan is het nummer bij een van de twee fout. */
const flagSharedMeters = (connections: RawRecord[]) => {
  for (const raw of connections) {
    const meter = compact(str(raw.meterNumber))
    const shared = connections.some(
      (other) => meter && compact(str(other.meterNumber)) === meter && str(other.product) !== str(raw.product),
    )
    if (shared) markUncertain(raw, ['meterNumber'])
  }
}

/**
 * Het model verschrijft zich soms bij lange cijferreeksen. Staat er precies één
 * nog niet gebruikte EAN in de tekst die er vrijwel gelijk aan is, dan is het die.
 */
const repairEans = (connections: RawRecord[], textEans: string[]) => {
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

const CUSTOMER_HINT = /klant|contractant|afnemer|naam|t\.a\.v|b\.?v\.?(\W|$)|v\.?o\.?f|stichting|vereniging/i
const nameOf = (customer: unknown) =>
  isRecord(customer)
    ? str(customer.tenaamstelling) || str(customer.legalName) || str(customer.tradeName) || str(customer.name)
    : ''

const DELIVERY_LABEL = /(lever\w*|aansluit\w*|object|verbruiks?|installatie|locatie)\s*-?\s*adres|adres\s+(van\s+)?(levering|aansluiting)|verbruiksplaats/i
const COMPANY_LABEL = /(vestigings|bezoek|bedrijfs|kantoor|statutair\w*\s*)adres/i

/** Alleen een vestigingsadres: waarschijnlijk ook het leveringsadres, maar dat moet iemand bevestigen. */
const usesCompanyAddress = (text: string) => COMPANY_LABEL.test(text) && !DELIVERY_LABEL.test(text)

/** Voor een AI met kleine limieten: leest het document in stukken en voegt die samen. */
export const extractInWindows = async (
  pages: SourcePage[],
  options: AiOptions,
): Promise<{ connections: ConnectionDraft[]; warnings: string[] }> => {
  const windows = buildWindows(pages)
  const hasScans = windows.some((window) => window[0].image)
  const answers: Array<{ data: RawRecord; window: Window }> = []
  const warnings: string[] = []
  const slow = hasScans ? ' (scan met gratis AI: reken op enkele minuten per pagina)' : ''
  const collect = async (window: Window, hint?: string) => {
    const eans = findReliableEanCodes(textOf(window))
    const list = eans.length ? `EAN-codes in dit deel, neem ze exact zo over: ${eans.join(', ')}.` : ''
    for (const data of await readWindow(window, options, hint ?? list)) {
      repairEans(records(data.connections), eans)
      flagSharedMeters(records(data.connections))
      answers.push({ data, window })
    }
  }

  for (const [index, window] of windows.entries()) {
    options.onProgress?.(
      ((hasScans ? 0.5 : 0.9) * index) / windows.length,
      (windows.length > 1 ? `Deel ${index + 1} van ${windows.length} lezen` : 'AI leest het document') + slow,
    )
    await collect(window)
  }

  const foundEans = () =>
    new Set(answers.flatMap(({ data }) => records(data.connections).map((raw) => compact(str(raw.eanCode)))))

  // Bij een scan is er geen tekst om mee te vergelijken en kan het model iets verzinnen.
  // Daarom lezen we ingezoomd nog een keer; wat verschilt moet een mens nakijken.
  const rereadScan = async (window: Window) => {
    const first = answers
      .filter((answer) => answer.window === window)
      .flatMap(({ data }) => records(data.connections))
    if (first.length === 0) return
    const second = (await readWindow(window, options, SCAN_HINT, true)).flatMap((data) =>
      records(data.connections),
    )
    const wrong = first.filter((raw) => eanOf(raw) && !hasValidEanChecksum(eanOf(raw)))
    const known = new Set(first.map(eanOf))
    const fresh = second.map(eanOf).filter((ean) => hasValidEanChecksum(ean) && !known.has(ean))
    repairEans(wrong, [...new Set(fresh)])
    for (const raw of wrong) markUncertain(raw, ['eanCode'])

    for (const raw of first) {
      const ean = eanOf(raw)
      if (!ean) continue
      const other = second.find((item) => eanOf(item) === ean)
      if (!other) {
        markUncertain(raw, ['eanCode'])
        continue
      }
      markUncertain(
        raw,
        COMPARED_FIELDS.filter(
          (field) => str(raw[field]) && str(other[field]) && compact(str(raw[field])) !== compact(str(other[field])),
        ),
      )
    }
    // Is een waarde bij één rij twijfelachtig, dan is dezelfde waarde dat bij andere rijen ook.
    for (const field of ['deliveryStreet', 'deliveryPostcode', 'deliveryCity']) {
      const disputed = new Set(
        first
          .filter((raw) => (raw.uncertainFields as string[] | undefined)?.includes(field))
          .map((raw) => compact(str(raw[field]))),
      )
      for (const raw of first) {
        if (str(raw[field]) && disputed.has(compact(str(raw[field])))) markUncertain(raw, [field])
      }
    }
    const repaired = new Set(first.map(eanOf))
    const extra = second.filter((raw) => hasValidEanChecksum(eanOf(raw)) && !repaired.has(eanOf(raw)))
    for (const raw of extra) markUncertain(raw, ['eanCode'])
    if (extra.length > 0) answers.push({ data: { customer: {}, connections: extra }, window })
  }

  // Tweede ronde: scans opnieuw lezen en navragen wat wel in de tekst staat maar ontbreekt.
  for (const [index, window] of windows.entries()) {
    options.onProgress?.(
      hasScans ? 0.5 + (0.45 * index) / windows.length : 0.9,
      hasScans ? `Controle: deel ${index + 1} van ${windows.length} nog een keer lezen${slow}` : 'Gegevens controleren',
    )
    if (window[0].image) {
      await rereadScan(window)
      continue
    }
    const found = foundEans()
    const missing = findReliableEanCodes(textOf(window)).filter((ean) => !found.has(ean))
    if (missing.length === 0) continue
    await collect(
      window,
      `Deze EAN-codes staan in de tekst maar ontbraken in je vorige antwoord: ${missing.slice(0, 20).join(', ')}. Geef alleen deze aansluitingen. Sla een code over als het geen aansluiting van de klant is.`,
    )
  }

  // Het model laat de klantnaam soms weg, ook als die er duidelijk staat. Dan vragen we die na.
  if (answers.length > 0 && !answers.some(({ data }) => nameOf(data.customer))) {
    const window = windows.find((item) => !item[0].image && CUSTOMER_HINT.test(textOf(item)))
    if (window) {
      const extra = await readWindow(
        window,
        options,
        'De klantnaam ontbrak in je vorige antwoord. Zoek de naam van de klant of contractant (niet de leverancier) en geef die als customer.tenaamstelling, met KvK-nummer en IBAN als die erbij staan. Geef connections als lege lijst.',
      )
      for (const data of extra) answers.push({ data: { customer: data.customer, connections: [] }, window })
    }
  }

  // Klantgegevens staan vaak alleen op de eerste pagina en gelden voor het hele document.
  const customers = answers.map(({ data }) => {
    const customer = data.customer as RawRecord
    const name = nameOf(customer)
    return { ...customer, tenaamstelling: name } as RawRecord
  })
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

  const companyAddress = usesCompanyAddress(windows.map(textOf).join('\n'))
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
          const doubtful = [
            ...(ean && !hasValidEanChecksum(ean) && !sourceText.includes(ean) ? ['eanCode'] : []),
            ...(companyAddress ? DELIVERY_FIELDS.filter((field) => checked[field]) : []),
          ]
          return doubtful.length > 0
            ? { ...checked, uncertainFields: [...new Set([...(checked.uncertainFields ?? []), ...doubtful])] }
            : checked
        })
    }),
  ).connections

  const final = new Set(connections.map((item) => item.eanCode))
  const missing = [...new Set(findReliableEanCodes(windows.map(textOf).join('\n')))].filter(
    (ean) => !final.has(ean),
  )
  if (companyAddress && connections.some((item) => item.deliveryStreet)) {
    warnings.push('Er staat alleen een vestigingsadres in het document. Controleer of dat ook het leveringsadres is.')
  }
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

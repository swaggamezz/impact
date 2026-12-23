import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { DocumentError } from './documentError'

GlobalWorkerOptions.workerSrc = pdfWorker

// Vercel laat 4,5 MB per verzoek toe; we blijven daar ruim onder.
export const MAX_UPLOAD_BYTES = 4_000_000
const RASTER_LONG_EDGE = 2576
const MIN_TEXT_CHARS_PER_PAGE = 40

export type PdfPart = { bytes: Uint8Array; firstPage: number; lastPage: number }

export const openPdf = async (data: ArrayBuffer): Promise<PDFDocumentProxy> => {
  try {
    return await getDocument({
      // pdf.js neemt de buffer over, dus altijd een kopie geven.
      data: new Uint8Array(data.slice(0)),
      // Nodig voor scans (JBIG2/JPEG2000) en niet-ingesloten lettertypes.
      wasmUrl: '/pdfjs/wasm/',
      cMapUrl: '/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/pdfjs/standard_fonts/',
    }).promise
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new DocumentError('Deze PDF is beveiligd met een wachtwoord. Verwijder het wachtwoord en upload opnieuw.')
    }
    throw new DocumentError('Deze PDF is beschadigd of geen geldige PDF.')
  }
}

export const isEncrypted = async (pdf: PDFDocumentProxy) => {
  const { info } = await pdf.getMetadata()
  return Boolean((info as { EncryptFilterName?: string | null }).EncryptFilterName)
}

/**
 * Leest de tekstlaag per pagina. Een lege string betekent: gescande pagina.
 * Tekst wordt per regel gegroepeerd zodat cijfers uit andere rijen niet plakken.
 */
export const readPageTexts = async (
  pdf: PDFDocumentProxy,
  signal?: AbortSignal,
): Promise<string[]> => {
  const pages: string[] = []
  for (let index = 1; index <= pdf.numPages; index += 1) {
    signal?.throwIfAborted()
    let text = ''
    try {
      const page = await pdf.getPage(index)
      const content = await page.getTextContent()
      let previousY: number | null = null
      let previousEnd = 0
      for (const item of content.items) {
        if (!('str' in item)) continue
        const x = item.transform[4] as number
        const y = item.transform[5] as number
        if (previousY !== null && Math.abs(y - previousY) > 2) text += '\n'
        else if (x - previousEnd > 12) text += '  '
        else if (x - previousEnd > 1) text += ' '
        text += item.str
        if (item.hasEOL) text += '\n'
        previousY = item.str || item.hasEOL ? y : previousY
        previousEnd = x + item.width
      }
      page.cleanup()
    } catch {
      text = ''
    }
    pages.push(text.replace(/\s/g, '').length >= MIN_TEXT_CHARS_PER_PAGE ? text : '')
  }
  return pages
}

export const renderPage = async (pdf: PDFDocumentProxy, pageNumber: number, longEdge = RASTER_LONG_EDGE) => {
  const page = await pdf.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: longEdge / Math.max(base.width, base.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  const context = canvas.getContext('2d')
  if (!context) throw new DocumentError('Deze browser kan de PDF niet tekenen.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: context, viewport }).promise
  page.cleanup()
  return canvas
}

export const canvasToJpeg = async (canvas: HTMLCanvasElement, maxBytes = MAX_UPLOAD_BYTES) => {
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    )
    if (blob && blob.size <= maxBytes) return blob
  }
  throw new DocumentError('Een pagina is te groot om te verwerken.')
}

/** Tekent pagina's als afbeelding en maakt er weer een gewone PDF van. */
const rasterPart = async (
  pdf: PDFDocumentProxy,
  firstPage: number,
  lastPage: number,
): Promise<Uint8Array> => {
  const { PDFDocument } = await import('pdf-lib')
  const output = await PDFDocument.create()
  for (let pageNumber = firstPage; pageNumber <= lastPage; pageNumber += 1) {
    const canvas = await renderPage(pdf, pageNumber)
    const jpeg = await canvasToJpeg(canvas, MAX_UPLOAD_BYTES - 50_000)
    const image = await output.embedJpg(await jpeg.arrayBuffer())
    // A4-formaat aanhouden: 842 punten voor de lange zijde.
    const scale = 842 / Math.max(canvas.width, canvas.height)
    const size: [number, number] = [canvas.width * scale, canvas.height * scale]
    output.addPage(size).drawImage(image, { x: 0, y: 0, width: size[0], height: size[1] })
    canvas.width = 0
    canvas.height = 0
  }
  return output.save()
}

/**
 * Knipt een PDF in delen die binnen de uploadlimiet passen. De originele
 * pagina's blijven behouden; alleen als dat niet kan (beveiligd, beschadigd of
 * één pagina die te groot is) wordt een pagina een scherpe afbeelding.
 * Levert de delen één voor één op, zodat grote scans het geheugen niet vullen.
 */
export async function* splitPdf(
  data: ArrayBuffer,
  pdf: PDFDocumentProxy,
  options: { firstPage: number; lastPage: number; forceRaster?: boolean; signal?: AbortSignal },
): AsyncGenerator<PdfPart> {
  const { firstPage, lastPage, signal } = options
  const isWhole = firstPage === 1 && lastPage === pdf.numPages
  if (!options.forceRaster && isWhole && data.byteLength <= MAX_UPLOAD_BYTES) {
    yield { bytes: new Uint8Array(data), firstPage, lastPage }
    return
  }

  const { PDFDocument } = await import('pdf-lib')
  let source: Awaited<ReturnType<typeof PDFDocument.load>> | null = null
  if (!options.forceRaster) {
    try {
      source = await PDFDocument.load(data, { updateMetadata: false })
      if (source.getPageCount() !== pdf.numPages) source = null
    } catch {
      source = null
    }
  }

  const build = async (first: number, last: number) => {
    if (source) {
      try {
        const output = await PDFDocument.create()
        const indices = Array.from({ length: last - first + 1 }, (_, index) => first - 1 + index)
        for (const page of await output.copyPages(source, indices)) output.addPage(page)
        return await output.save()
      } catch {
        source = null
      }
    }
    return rasterPart(pdf, first, last)
  }

  const averagePageBytes = source ? data.byteLength / pdf.numPages : 1_200_000
  const step = Math.max(1, Math.min(20, Math.floor((MAX_UPLOAD_BYTES * 0.85) / averagePageBytes)))
  const queue: Array<[number, number]> = []
  for (let first = firstPage; first <= lastPage; first += step) {
    queue.push([first, Math.min(lastPage, first + step - 1)])
  }

  while (queue.length > 0) {
    signal?.throwIfAborted()
    const [first, last] = queue.shift()!
    let bytes = await build(first, last)
    if (bytes.byteLength > MAX_UPLOAD_BYTES) {
      if (last > first) {
        const middle = Math.floor((first + last) / 2)
        queue.unshift([first, middle], [middle + 1, last])
        continue
      }
      bytes = await rasterPart(pdf, first, last)
    }
    yield { bytes, firstPage: first, lastPage: last }
  }
}

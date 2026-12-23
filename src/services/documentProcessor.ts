import type { ConnectionDraft } from '../models/connection'
import { mergeByEan } from '../utils/mergeConnections'
import {
  deleteParts,
  extractWithAi,
  uploadPart,
  type AiInput,
  type UploadedPart,
} from './aiExtraction'
import { ApiError, usesPageWindows } from './apiClient'
import { isAiEnabled } from './extractionConfig'
import { extractConnectionsFromText } from './extractorService'
import { prepareImage } from './imageService'
import { canvasToImages, extractInWindows, splitText } from './windowExtraction'
import { DocumentError } from './documentError'
import {
  isEncrypted,
  openPdf,
  readPageTexts,
  renderPage,
  splitPdf,
} from './pdfService'

export type FileKind = 'photo' | 'pdf' | 'excel'
export type ProcessResult = { connections: ConnectionDraft[]; warnings: string[] }
export type ProcessOptions = {
  signal?: AbortSignal
  onProgress?: (fraction: number, message: string) => void
}

// Boven dit aantal pagina's gaat een PDF in delen naar de AI.
const PAGES_PER_RUN = 80

const scaled =
  (options: ProcessOptions, from: number, to: number) => (fraction: number, message: string) =>
    options.onProgress?.(from + (to - from) * fraction, message)

const processPhoto = async (file: File, options: ProcessOptions): Promise<ProcessResult> => {
  options.onProgress?.(0.05, 'Foto voorbereiden')
  const { blob, canvas } = await prepareImage(file)
  if (!isAiEnabled()) {
    const { recognizeCanvas } = await import('./ocrService')
    const text = await recognizeCanvas(canvas, (progress) =>
      options.onProgress?.(0.1 + progress * 0.8, 'Bezig met OCR'),
    )
    return { connections: extractConnectionsFromText(text, { source: 'OCR_PHOTO' }), warnings: [] }
  }
  if (usesPageWindows()) {
    return extractInWindows([{ page: 1, image: (zoom) => canvasToImages(canvas, zoom) }], {
      source: 'OCR_PHOTO',
      fileName: file.name,
      signal: options.signal,
      onProgress: scaled(options, 0.1, 1),
    })
  }
  const parts: UploadedPart[] = []
  try {
    options.onProgress?.(0.15, 'Foto uploaden')
    parts.push({
      fileId: await uploadPart(blob, options.signal),
      kind: 'image',
      firstPage: 1,
      lastPage: 1,
    })
    return await extractWithAi(
      { parts },
      {
        source: 'OCR_PHOTO',
        fileName: file.name,
        signal: options.signal,
        onProgress: scaled(options, 0.3, 1),
      },
    )
  } finally {
    void deleteParts(parts)
  }
}

const processPdf = async (file: File, options: ProcessOptions): Promise<ProcessResult> => {
  const { signal } = options
  options.onProgress?.(0.02, 'PDF openen')
  const data = await file.arrayBuffer()
  const pdf = await openPdf(data)
  try {
    const pageTexts = await readPageTexts(pdf, signal)

    if (!isAiEnabled()) {
      const { recognizeCanvas } = await import('./ocrService')
      const texts: string[] = []
      for (let page = 1; page <= pdf.numPages; page += 1) {
        signal?.throwIfAborted()
        options.onProgress?.((page - 1) / pdf.numPages, `Pagina ${page} van ${pdf.numPages} lezen`)
        texts.push(pageTexts[page - 1] || (await recognizeCanvas(await renderPage(pdf, page))))
      }
      return {
        connections: extractConnectionsFromText(texts.join('\n'), { source: 'OCR_PDF' }),
        warnings: [],
      }
    }

    if (usesPageWindows()) {
      return await extractInWindows(
        pageTexts.map((text, index) => ({
          page: index + 1,
          ...(text ? { text } : { image: async (zoom: boolean) => canvasToImages(await renderPage(pdf, index + 1), zoom) }),
        })),
        {
          source: 'OCR_PDF',
          fileName: file.name,
          signal,
          onProgress: scaled(options, 0.05, 1),
        },
      )
    }

    const encrypted = await isEncrypted(pdf)
    const runs: Array<[number, number]> = []
    for (let first = 1; first <= pdf.numPages; first += PAGES_PER_RUN) {
      runs.push([first, Math.min(pdf.numPages, first + PAGES_PER_RUN - 1)])
    }

    const processRun = async (
      [firstPage, lastPage]: [number, number],
      report: (fraction: number, message: string) => void,
      forceRaster: boolean,
    ): Promise<ProcessResult> => {
      const parts: UploadedPart[] = []
      try {
        report(0.03, 'Document uploaden')
        for await (const part of splitPdf(data, pdf, { firstPage, lastPage, forceRaster, signal })) {
          const blob = new Blob([part.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
          parts.push({
            fileId: await uploadPart(blob, signal),
            kind: 'pdf',
            firstPage: part.firstPage,
            lastPage: part.lastPage,
          })
          const done = (part.lastPage - firstPage + 1) / (lastPage - firstPage + 1)
          report(0.03 + done * 0.27, `Pagina ${part.lastPage} van ${pdf.numPages} geüpload`)
        }
        const input: AiInput = { parts, pageTexts, firstPage, lastPage }
        return await extractWithAi(input, {
          source: 'OCR_PDF',
          fileName: file.name,
          signal,
          onProgress: (fraction, message) => report(0.3 + fraction * 0.7, message),
        })
      } catch (error) {
        // Sommige PDF's openen hier wel maar bij de AI niet. Als afbeelding lukt het dan meestal.
        if (!forceRaster && error instanceof ApiError && error.code === 'bad_document') {
          report(0.03, 'PDF omzetten en opnieuw proberen')
          return processRun([firstPage, lastPage], report, true)
        }
        throw error
      } finally {
        void deleteParts(parts)
      }
    }

    const connections: ConnectionDraft[] = []
    const warnings: string[] = []
    for (const [index, run] of runs.entries()) {
      const result = await processRun(
        run,
        scaled(options, 0.05 + (0.95 * index) / runs.length, 0.05 + (0.95 * (index + 1)) / runs.length),
        encrypted,
      )
      connections.push(...result.connections)
      warnings.push(...result.warnings)
    }
    if (runs.length > 1) fillCustomerFromFirst(connections)
    return { connections: mergeByEan(connections).connections, warnings }
  } finally {
    void pdf.loadingTask.destroy()
  }
}

const SHARED_FIELDS = [
  'legalName', 'tradeName', 'legalForm', 'kvkNumber', 'vatNumber', 'iban', 'authorizedSignatory',
  'authorizedSignatoryRole', 'contactEmail', 'contactPhone', 'invoiceEmail', 'supplier',
] as const

/** Bij lange PDF's staan de klantgegevens vaak alleen in het eerste deel. */
const fillCustomerFromFirst = (connections: ConnectionDraft[]) => {
  const first = connections.find((connection) => connection.tenaamstelling)
  if (!first) return
  for (const connection of connections) {
    if (connection.tenaamstelling && connection.tenaamstelling !== first.tenaamstelling) continue
    connection.tenaamstelling ||= first.tenaamstelling
    for (const field of SHARED_FIELDS) {
      if (!connection[field] && first[field]) {
        connection[field] = first[field]
        connection.uncertainFields = [...new Set([...(connection.uncertainFields ?? []), field])]
      }
    }
  }
}

const processWord = async (file: File, options: ProcessOptions): Promise<ProcessResult> => {
  options.onProgress?.(0.1, 'Word-document lezen')
  const mammoth = await import('mammoth/mammoth.browser')
  const buffer = await file.arrayBuffer()
  let text: string
  let html: string
  try {
    text = (await mammoth.extractRawText({ arrayBuffer: buffer })).value
    // HTML houdt rijen en kolommen van tabellen intact; losse tekst niet.
    html = (await mammoth.convertToHtml({ arrayBuffer: buffer })).value
      .replace(/<img[^>]*>/g, '')
      .replace(/<a id="[^"]*"><\/a>/g, '')
  } catch {
    throw new DocumentError('Dit Word-document kan niet geopend worden. Sla het op als .docx of PDF.')
  }
  if (!text.trim()) {
    throw new DocumentError('Dit Word-document bevat geen tekst. Sla een scan op als PDF.')
  }
  if (!isAiEnabled()) {
    return { connections: extractConnectionsFromText(text, { source: 'EXCEL' }), warnings: [] }
  }
  if (usesPageWindows()) {
    return extractInWindows(
      splitText(html.replace(/<\/(p|tr|h\d|li)>/g, '$&\n')).map((text) => ({ page: 0, text })),
      {
        source: 'EXCEL',
        fileName: file.name,
        signal: options.signal,
        onProgress: scaled(options, 0.2, 1),
      },
    )
  }
  const plain = html.replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  return extractWithAi(
    { text: html, plainText: plain },
    {
      source: 'EXCEL',
      fileName: file.name,
      signal: options.signal,
      onProgress: scaled(options, 0.2, 1),
    },
  )
}

export const processFile = async (
  kind: FileKind,
  file: File,
  options: ProcessOptions = {},
): Promise<ProcessResult> => {
  if (file.size === 0) throw new DocumentError('Dit bestand is leeg.')
  if (kind === 'photo') return processPhoto(file, options)
  if (kind === 'pdf') return processPdf(file, options)
  if (/\.docx$/i.test(file.name) || file.type.includes('wordprocessingml')) {
    return processWord(file, options)
  }
  options.onProgress?.(0.2, 'Spreadsheet lezen')
  const { extractFromSpreadsheet } = await import('./spreadsheetService')
  return extractFromSpreadsheet(file, { useAi: isAiEnabled(), signal: options.signal })
}

/** Foutmelding in gewone taal. */
export const describeError = (error: unknown) => {
  if (error instanceof DocumentError || error instanceof ApiError) return error.message
  return 'Dit bestand kan niet gelezen worden.'
}

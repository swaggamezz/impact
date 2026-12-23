import type Anthropic from '@anthropic-ai/sdk'
import {
  FILE_ID_PATTERN,
  getClient,
  getModel,
  hasApiKey,
  toFailure,
  type ApiFailure,
} from './_lib/anthropic.js'
import {
  COLUMNS_PROMPT,
  COLUMNS_SCHEMA,
  EXTRACTION_SCHEMA,
  SYSTEM_PROMPT,
} from './_lib/extractSchema.js'
import { hasGroqKey, runGroq } from './_lib/groq.js'
import { guard, json } from './_lib/http.js'

const MAX_TEXT_CHARS = 1_200_000
const MAX_PARTS = 120
const MAX_IMAGES = 3
const IMAGE_PATTERN = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/
const MAX_DETAIL_ITEMS = 12
const FIRST_BATCH = 8
const MAX_OUTPUT_TOKENS = 48_000
const PING_INTERVAL_MS = 5_000

type DocumentPart = { fileId: string; kind: 'pdf' | 'image'; firstPage: number; lastPage: number }
type DetailItem = { eanCode: string; label: string; page: number; hint: string }
type ExtractBody =
  | { mode: 'columns'; columns: Array<{ header: string; samples: string[] }> }
  | { mode: 'document'; parts: DocumentPart[]; images: string[]; text: string; hint: string; items: DetailItem[] }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// Alles van de client gaat als één regel de prompt in, met een maximale lengte.
const line = (value: unknown, max = 200) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
const page = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0

const parseBody = (value: unknown): ExtractBody | null => {
  if (!isObject(value)) return null

  if (value.mode === 'columns') {
    if (!Array.isArray(value.columns) || value.columns.length === 0 || value.columns.length > 300) {
      return null
    }
    return {
      mode: 'columns',
      columns: value.columns.map((column) => ({
        header: isObject(column) ? line(column.header, 120) : '',
        samples:
          isObject(column) && Array.isArray(column.samples)
            ? column.samples.slice(0, 5).map((sample) => line(sample, 80))
            : [],
      })),
    }
  }

  if (value.mode !== 'document') return null
  const text = typeof value.text === 'string' ? value.text : ''
  const rawParts = Array.isArray(value.parts) ? value.parts : []
  if (rawParts.length > MAX_PARTS || text.length > MAX_TEXT_CHARS) return null
  const parts: DocumentPart[] = []
  for (const part of rawParts) {
    if (!isObject(part) || typeof part.fileId !== 'string' || !FILE_ID_PATTERN.test(part.fileId)) {
      return null
    }
    parts.push({
      fileId: part.fileId,
      kind: part.kind === 'image' ? 'image' : 'pdf',
      firstPage: page(part.firstPage) || 1,
      lastPage: page(part.lastPage) || 1,
    })
  }
  // Losse afbeeldingen zijn alleen voor Groq; Claude krijgt bestanden via parts.
  const images = Array.isArray(value.images) ? value.images : []
  if (images.length > MAX_IMAGES) return null
  if (!images.every((image) => typeof image === 'string' && IMAGE_PATTERN.test(image))) return null
  if (parts.length === 0 && images.length === 0 && !text.trim()) return null

  const items = (Array.isArray(value.items) ? value.items : [])
    .slice(0, MAX_DETAIL_ITEMS)
    .filter(isObject)
    .map((item) => ({
      eanCode: line(item.eanCode, 30),
      label: line(item.label, 160),
      page: page(item.page),
      hint: line(item.hint, 200),
    }))
  return { mode: 'document', parts, images, text, hint: line(value.hint, 1000), items }
}

const buildDocumentContent = (
  body: Extract<ExtractBody, { mode: 'document' }>,
): Anthropic.ContentBlockParam[] => {
  const content: Anthropic.ContentBlockParam[] = []
  for (const part of body.parts) {
    const label =
      part.firstPage === part.lastPage
        ? `Pagina ${part.firstPage}`
        : `Pagina ${part.firstPage} t/m ${part.lastPage}`
    content.push({ type: 'text', text: `${label} van het document:` })
    content.push(
      part.kind === 'image'
        ? { type: 'image', source: { type: 'file', file_id: part.fileId } }
        : { type: 'document', source: { type: 'file', file_id: part.fileId } },
    )
  }
  if (body.text.trim()) {
    content.push({ type: 'text', text: `<document>\n${body.text}\n</document>` })
  }
  // Vervolgvragen over hetzelfde document lezen het zo uit de cache.
  const last = content[content.length - 1]
  if (last && 'type' in last && (last.type === 'text' || last.type === 'document' || last.type === 'image')) {
    last.cache_control = { type: 'ephemeral' }
  }

  if (body.items.length === 0) {
    content.push({
      type: 'text',
      text: `Maak de volledige inventory van alle aansluitingen in dit document. Zet in connections de volledige gegevens van de eerste ${FIRST_BATCH} aansluitingen uit de inventory, in dezelfde volgorde. De rest vraag ik daarna op.`,
    })
  } else {
    const items = body.items
      .map((item, index) =>
        [
          `${index + 1}.`,
          item.eanCode ? `EAN ${item.eanCode}` : 'zonder EAN',
          item.label,
          item.page ? `(pagina ${item.page})` : '',
          item.hint ? `Let op: ${item.hint}` : '',
        ]
          .filter(Boolean)
          .join(' '),
      )
      .join('\n')
    content.push({
      type: 'text',
      text: `Zet in connections de volledige gegevens van precies deze aansluitingen, in deze volgorde. Laat inventory leeg. Sla een regel over als die bij nader inzien geen aansluiting is, en meld dat in warning.\n\n${items}`,
    })
  }
  return content
}

const describeColumns = (body: Extract<ExtractBody, { mode: 'columns' }>) =>
  body.columns
    .map((column, index) => `${index}. "${column.header}" | ${column.samples.join(' | ')}`)
    .join('\n')

const buildRequest = (body: ExtractBody) => {
  if (body.mode === 'columns') {
    const columns = describeColumns(body)
    return {
      system: COLUMNS_PROMPT,
      schema: COLUMNS_SCHEMA,
      effort: 'low' as const,
      content: [{ type: 'text', text: columns }] as Anthropic.ContentBlockParam[],
    }
  }
  return {
    system: SYSTEM_PROMPT,
    schema: EXTRACTION_SCHEMA,
    effort: 'medium' as const,
    content: buildDocumentContent(body),
  }
}

const incomplete: ApiFailure = {
  status: 502,
  code: 'ai_incomplete',
  error: 'De AI gaf geen compleet antwoord.',
  retryable: true,
}

const runExtraction = async (
  body: ExtractBody,
  signal: AbortSignal,
): Promise<{ data: unknown } | { failure: ApiFailure }> => {
  if (!hasApiKey()) {
    return runGroq(
      body.mode === 'columns' ? { mode: 'columns', text: describeColumns(body) } : body,
      signal,
    )
  }
  const { system, schema, effort, content } = buildRequest(body)
  const message = await getClient()
    .messages.stream(
      {
        model: getModel(),
        max_tokens: MAX_OUTPUT_TOKENS,
        system,
        messages: [{ role: 'user', content }],
        output_config: { effort, format: { type: 'json_schema', schema } },
      },
      { signal },
    )
    .finalMessage()

  if (message.stop_reason === 'refusal') {
    return {
      failure: { status: 422, code: 'refused', error: 'De AI wil dit document niet verwerken.', retryable: false },
    }
  }
  if (message.stop_reason === 'model_context_window_exceeded') {
    return {
      failure: { status: 422, code: 'bad_document', error: 'Dit document is te groot voor de AI.', retryable: false },
    }
  }
  if (message.stop_reason !== 'end_turn') return { failure: incomplete }

  const texts = message.content.filter((block) => block.type === 'text')
  const text = texts[texts.length - 1]?.text
  try {
    return { data: JSON.parse(text ?? '') }
  } catch {
    return { failure: incomplete }
  }
}

/**
 * Antwoordt met NDJSON: eerst {type:"ping"}-regels zodat de verbinding open
 * blijft bij lange documenten, daarna één {type:"result"} of {type:"error"}.
 */
async function handler(request: Request) {
  const denied = guard(request, ['POST'])
  if (denied) return denied
  if (!hasApiKey() && !hasGroqKey()) {
    return json(500, { code: 'ai_config', error: 'Er is geen AI-sleutel ingesteld op de server.' })
  }

  let body: ExtractBody | null = null
  try {
    body = parseBody(await request.json())
  } catch {
    // Valt door naar de melding hieronder.
  }
  if (!body) return json(400, { error: 'Ongeldig verzoek.' })
  const validBody = body

  const encoder = new TextEncoder()
  const abort = new AbortController()
  request.signal?.addEventListener('abort', () => abort.abort())

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (value: unknown) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`))
        } catch {
          // De client heeft de verbinding al verbroken.
        }
      }
      send({ type: 'ping' })
      const timer = setInterval(() => send({ type: 'ping' }), PING_INTERVAL_MS)
      try {
        const result = await runExtraction(validBody, abort.signal)
        send('data' in result ? { type: 'result', data: result.data } : { type: 'error', ...result.failure })
      } catch (error) {
        if (!abort.signal.aborted) send({ type: 'error', ...toFailure(error) })
      } finally {
        clearInterval(timer)
        try {
          controller.close()
        } catch {
          // Al gesloten.
        }
      }
    },
    cancel() {
      abort.abort()
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
    },
  })
}

// Node-functie op Vercel; de Edge-runtime ondersteunt de AI-SDK niet.
export default { fetch: handler }

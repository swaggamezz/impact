import type { ApiFailure } from './anthropic.js'
import { COLUMN_FIELDS, COLUMNS_PROMPT, PRODUCTS, SEGMENTS, SYSTEM_PROMPT, TELEMETRY_TYPES } from './extractSchema.js'

const API_URL = 'https://api.groq.com/openai/v1/chat/completions'
const TEXT_MODEL = 'openai/gpt-oss-120b'
// Heeft een eigen daglimiet. Minder nauwkeurig, dus alleen als de eerste op is.
const BACKUP_TEXT_MODEL = 'openai/gpt-oss-20b'
const VISION_MODEL = 'qwen/qwen3.8-27b'
// Het gratis account telt vraag + maximaal antwoord samen mee per minuut (8000 tokens).
const MAX_OUTPUT_TOKENS = 3200
// Duurt wachten langer dan dit, dan is het de daglimiet en heeft herhalen geen zin.
const MAX_WAIT_SECONDS = 120

export const hasGroqKey = () => Boolean(process.env.GROQ_API_KEY?.trim())

const RULES = SYSTEM_PROMPT.split('\nUitvoer\n')[0]

// Lege velden weglaten scheelt meer dan de helft van het antwoord.
const OUTPUT = `Uitvoer
Geef alleen JSON: {"customer":{...},"connections":[{...}],"warning":""}. Laat elk veld dat je niet vindt helemaal weg. Alle waarden zijn tekst, behalve page (getal) en uncertainFields (lijst met veldnamen).
- Zet ALLE aansluitingen van het aangeleverde deel in connections, elk precies één keer. Dit kan een deel van een groter document zijn; staat er alleen klantinformatie in, vul dan alleen customer.
- Een lege EAN-cel in een tabel betekent: geen aansluiting voor dat product. Verzin nooit een EAN.
- Neem van elke tabelrij alle kolommen mee, ook een los huisnummer of meternummer.
- Zet een meternummer alleen bij het product waar het bij hoort (stroom of gas). Weet je dat niet, laat het dan weg.
- Vul KvK-nummer en IBAN van de klant altijd in als ze er staan, ook als ze maar één keer in een kop of regel voorkomen.
- Vul customer.tenaamstelling altijd in als de naam van de klant ergens staat, ook als die alleen in de titel of kop staat.
- Heeft een tabel een kolom met bedrijf, entiteit of KvK, of verschilt de klant per blok, vul dan bij ELKE aansluiting tenaamstelling en kvkNumber uit die rij in.
- Bij groepen met een adres als tussenkop horen alle rijen eronder bij dat adres, tot de volgende tussenkop.
- Staan er meer IBAN's, neem dan alleen het rekeningnummer waarvan wordt geïncasseerd of dat bij de klant staat, nooit dat van de leverancier.
- customer: tenaamstelling (klantnaam), legalForm, kvkNumber, vatNumber, iban, authorizedSignatory, authorizedSignatoryRole, contactEmail, contactPhone, website, invoiceEmail, invoiceStreet, invoiceHouseNumber, invoiceHouseNumberAddition, invoicePostcode, invoiceCity, supplier (één naam van de energieleverancier, bijv. Eneco).
- connections: eanCode (18 cijfers), product (${PRODUCTS.join('|')}), deliveryStreet, deliveryHouseNumber (alleen cijfers), deliveryHouseNumberAddition, deliveryPostcode, deliveryCity, gridOperator (netbeheerder), marketSegment (${SEGMENTS.join('|')}), meterNumber, telemetryCode, telemetryType (${TELEMETRY_TYPES.join('|')}), contractNumber, contractEnd (JJJJ-MM-DD), annualUsageNormal (met eenheid), annualUsageLow, notes, page, uncertainFields. Alleen als het afwijkt van customer ook: tenaamstelling, kvkNumber, iban, supplier.`

const COLUMNS_OUTPUT = `Geef alleen JSON: {"columns":[{"index":0,"field":"eanCode"}]}. Toegestane velden: ${COLUMN_FIELDS.join(', ')}, geen.`

const BACKUP_WARNING =
  'De daglimiet van het beste gratis AI-model is op. Dit document is met een kleiner model gelezen; controleer het extra goed.'

const failure = (status: number, code: string, error: string, retryable = false): { failure: ApiFailure } => ({
  failure: { status, code, error, retryable },
})
const incomplete = () => failure(502, 'ai_incomplete', 'De AI gaf geen compleet antwoord.', true)
const tooLong = () => failure(422, 'too_long', 'Dit deel van het document is te groot voor de AI.')

export type GroqInput =
  | { mode: 'columns'; text: string }
  | { mode: 'document'; text: string; images: string[]; hint: string }

type GroqResult = { data: unknown } | { failure: ApiFailure }

export const runGroq = async (input: GroqInput, signal: AbortSignal): Promise<GroqResult> => {
  const images = input.mode === 'document' ? input.images : []
  if (images.length) return callGroq(VISION_MODEL, input, images, signal)
  const result = await callGroq(TEXT_MODEL, input, images, signal)
  if (!('failure' in result) || result.failure.code !== 'daily_limit') return result
  const backup = await callGroq(BACKUP_TEXT_MODEL, input, images, signal)
  if ('data' in backup && input.mode === 'document' && typeof backup.data === 'object' && backup.data) {
    const own = (backup.data as { warning?: unknown }).warning
    const warning = [BACKUP_WARNING, typeof own === 'string' ? own : ''].filter(Boolean).join(' ')
    return { data: { ...backup.data, warning } }
  }
  return backup
}

const callGroq = async (
  model: string,
  input: GroqInput,
  images: string[],
  signal: AbortSignal,
): Promise<GroqResult> => {
  const system =
    input.mode === 'columns' ? `${COLUMNS_PROMPT}\n\n${COLUMNS_OUTPUT}` : `${RULES}\n${OUTPUT}`
  const text =
    input.mode === 'columns'
      ? input.text
      : [input.text && `<document>\n${input.text}\n</document>`, input.hint, 'Geef de JSON.']
          .filter(Boolean)
          .join('\n\n')

  let response: Response
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY?.trim()}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        reasoning_effort: images.length ? 'none' : 'low',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          {
            role: 'user',
            content: images.length
              ? [
                  ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
                  { type: 'text', text },
                ]
              : text,
          },
        ],
      }),
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw error
    return failure(503, 'ai_unavailable', 'De AI-dienst is even niet bereikbaar.', true)
  }

  if (!response.ok) {
    const details = (await response.text()).slice(0, 400)
    // Alleen status en code loggen: een foutdetail kan documentinhoud bevatten.
    const code = /"code"\s*:\s*"([a-z_]+)"/.exec(details)?.[1] ?? ''
    console.error('Groq-fout', response.status, code, response.headers.get('retry-after') ?? '', /\((\w+)\): Limit \d+/.exec(details)?.[0] ?? '')
    if (response.status === 413) return tooLong()
    if (response.status === 429) {
      // Bij de antwoordlimiet (1000 tokens per minuut voor beeld) noemt Groq geen wachttijd.
      const seconds = Number(response.headers.get('retry-after')) || 40
      if (seconds > MAX_WAIT_SECONDS) {
        return failure(429, 'daily_limit', `De gratis AI-limiet is op. Probeer het over ongeveer ${Math.ceil(seconds / 60)} minuten opnieuw.`)
      }
      const limited = failure(429, 'rate_limit', 'De AI-limiet is bereikt. Probeer het zo opnieuw.', true)
      limited.failure.retryAfterSeconds = seconds + 1
      return limited
    }
    if (response.status === 401 || response.status === 403) {
      return failure(500, 'ai_config', 'De Groq-sleutel klopt niet of is ingetrokken.')
    }
    if (response.status === 404) return failure(500, 'ai_config', 'Dit AI-model bestaat niet meer bij Groq.')
    if (code === 'json_validate_failed') return incomplete()
    if (response.status === 400) return failure(422, 'bad_document', 'De AI kan dit document niet openen.')
    return failure(503, 'ai_unavailable', 'De AI-dienst is even niet bereikbaar.', true)
  }

  const result = (await response.json()) as {
    choices?: Array<{ finish_reason?: string; message?: { content?: string } }>
    usage?: { prompt_tokens?: number; completion_tokens?: number }
  }
  console.info(
    'Groq', model, result.usage?.prompt_tokens, result.usage?.completion_tokens,
    'per minuut', response.headers.get('x-ratelimit-limit-tokens'),
    'verzoeken', response.headers.get('x-ratelimit-remaining-requests'),
  )
  const choice = result.choices?.[0]
  if (choice?.finish_reason === 'length') return tooLong()
  try {
    return { data: JSON.parse(choice?.message?.content ?? '') }
  } catch {
    return incomplete()
  }
}

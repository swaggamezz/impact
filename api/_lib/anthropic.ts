import Anthropic from '@anthropic-ai/sdk'

export const DEFAULT_MODEL = 'claude-sonnet-5-6'

export const getModel = () => process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL

export const hasApiKey = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim())

export const getClient = () => new Anthropic({ maxRetries: 3 })

export const FILE_ID_PATTERN = /^file_[A-Za-z0-9_-]{8,128}$/

export type ApiFailure = {
  status: number
  code: string
  error: string
  retryable: boolean
  retryAfterSeconds?: number
}

/** Vertaalt fouten van de AI-dienst naar iets waar de gebruiker wat mee kan. */
export const toFailure = (error: unknown): ApiFailure => {
  // Alleen de foutmelding van de dienst loggen, nooit documentinhoud.
  if (error instanceof Anthropic.APIError) {
    console.error('AI-fout', error.status, error.requestID, error.message.slice(0, 300))
  } else {
    console.error('AI-fout', error instanceof Error ? error.message.slice(0, 300) : 'onbekend')
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return { status: 500, code: 'ai_config', error: 'De API-sleutel voor de AI klopt niet.', retryable: false }
  }
  if (error instanceof Anthropic.PermissionDeniedError || error instanceof Anthropic.NotFoundError) {
    return {
      status: 500,
      code: 'ai_config',
      error: 'De AI-dienst weigert dit model of bestand. Controleer ANTHROPIC_MODEL en de API-sleutel.',
      retryable: false,
    }
  }
  if (error instanceof Anthropic.RateLimitError) {
    const header = Number(error.headers?.get('retry-after'))
    return {
      status: 429,
      code: 'rate_limit',
      error: 'De AI-limiet is bereikt. Probeer het later opnieuw of verhoog de limiet van je API-account.',
      retryable: true,
      retryAfterSeconds: Number.isFinite(header) && header > 0 ? header : undefined,
    }
  }
  if (error instanceof Anthropic.BadRequestError) {
    return {
      status: 422,
      code: 'bad_document',
      error: 'De AI kan dit document niet openen.',
      retryable: false,
    }
  }
  if (error instanceof Anthropic.APIError && error.status === 402) {
    return { status: 500, code: 'ai_config', error: 'Het tegoed van het AI-account is op.', retryable: false }
  }
  if (error instanceof Anthropic.APIError && error.status === 413) {
    return { status: 422, code: 'bad_document', error: 'Dit document is te groot voor de AI.', retryable: false }
  }
  return {
    status: 503,
    code: 'ai_unavailable',
    error: 'De AI-dienst is even niet bereikbaar.',
    retryable: true,
  }
}

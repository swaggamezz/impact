const ACCESS_CODE_KEY = 'impact-energy.access-code'
const MAX_ATTEMPTS = 5
// Een minuutlimiet gaat vanzelf voorbij; daar mag het wachten langer duren.
const MAX_RATE_LIMIT_ATTEMPTS = 10
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504, 529])

export class ApiError extends Error {
  status: number
  code: string
  retryable: boolean
  retryAfterSeconds?: number

  constructor(
    message: string,
    options: { status: number; code?: string; retryable?: boolean; retryAfterSeconds?: number },
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = options.status
    this.code = options.code ?? ''
    this.retryable = options.retryable ?? false
    this.retryAfterSeconds = options.retryAfterSeconds
  }
}

export const isAbortError = (error: unknown) =>
  error instanceof Error && error.name === 'AbortError'

export const getAccessCode = () => {
  try {
    return localStorage.getItem(ACCESS_CODE_KEY) ?? ''
  } catch {
    return ''
  }
}

export const setAccessCode = (code: string) => {
  try {
    if (code) localStorage.setItem(ACCESS_CODE_KEY, code)
    else localStorage.removeItem(ACCESS_CODE_KEY)
  } catch {
    // Privémodus zonder opslag: de code geldt dan alleen niet na herladen.
  }
}

export const accessHeaders = (code = getAccessCode()): Record<string, string> =>
  code ? { 'x-access-code': encodeURIComponent(code) } : {}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Gestopt', 'AbortError'))
    }
    if (signal?.aborted) {
      reject(new DOMException('Gestopt', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

export const errorFromPayload = (payload: unknown, status: number) => {
  const data = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<
    string,
    unknown
  >
  return new ApiError(typeof data.error === 'string' ? data.error : `Serverfout (${status}).`, {
    status: typeof data.status === 'number' ? data.status : status,
    code: typeof data.code === 'string' ? data.code : '',
    retryable:
      typeof data.retryable === 'boolean'
        ? data.retryable
        : RETRYABLE_STATUS.has(status) && !String(data.code ?? '').startsWith('access_'),
    retryAfterSeconds:
      typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
  })
}

const toApiError = async (response: Response) => {
  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    // Geen JSON, bijvoorbeeld een foutpagina van de host.
  }
  const isJson = typeof payload === 'object' && payload !== null
  const error = errorFromPayload(payload, response.status)
  // Configuratiefouten (500 met uitleg) hebben geen zin om te herhalen.
  if (isJson && error.code === 'ai_config') error.retryable = false
  return error
}

/** Voert een verzoek uit en probeert tijdelijke fouten vanzelf opnieuw. */
export const withRetry = async <T>(
  action: () => Promise<T>,
  signal?: AbortSignal,
  baseDelayMs = 1500,
): Promise<T> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await action()
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw error
      const isNetworkError = error instanceof TypeError
      const retryable = isNetworkError || (error instanceof ApiError && error.retryable)
      const limited = error instanceof ApiError && error.code === 'rate_limit'
      if (!retryable || attempt >= (limited ? MAX_RATE_LIMIT_ATTEMPTS : MAX_ATTEMPTS)) {
        throw isNetworkError
          ? new ApiError('Geen verbinding met de server.', { status: 0, code: 'network' })
          : error
      }
      const suggested = error instanceof ApiError ? (error.retryAfterSeconds ?? 0) * 1000 : 0
      const backoff = baseDelayMs * 2 ** (attempt - 1) * (0.75 + Math.random() * 0.5)
      await wait(Math.min(60_000, Math.max(suggested, backoff)), signal)
    }
  }
}

export const apiFetch = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(path, {
    ...init,
    headers: { ...accessHeaders(), ...(init.headers as Record<string, string> | undefined) },
  })
  if (!response.ok) throw await toApiError(response)
  return response
}

/** Leest een NDJSON-antwoord en geeft de data van de resultaatregel terug. */
export const readResultStream = async (response: Response): Promise<unknown> => {
  if (!response.body) throw new ApiError('Leeg antwoord van de server.', { status: 502, retryable: true })
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = done ? '' : (lines.pop() ?? '')
    for (const line of lines) {
      if (!line.trim()) continue
      let event: { type?: string; data?: unknown }
      try {
        event = JSON.parse(line) as typeof event
      } catch {
        continue
      }
      if (event.type === 'result') return event.data
      if (event.type === 'error') throw errorFromPayload(event, 502)
    }
    if (done) {
      throw new ApiError('De verbinding is te vroeg verbroken.', { status: 502, retryable: true })
    }
  }
}

export type SessionState = {
  access: 'ok' | 'invalid' | 'missing' | 'blocked' | 'not_configured'
  aiProvider?: 'claude' | 'groq' | 'none'
  /** Of de online opslag op de server is ingesteld. */
  dossier?: boolean
  kvkTestMode?: boolean
}

let current: SessionState | null = null
/** Wat de server bij het openen van de app meldde. */
export const currentSession = () => current
/** Groq heeft geen bestandsopslag en kleine limieten; dan lezen we per paar pagina's. */
export const usesPageWindows = () => current?.aiProvider === 'groq'

/** null betekent: er is geen server (statische hosting). */
export const getSession = async (code?: string): Promise<SessionState | null> => {
  try {
    const response = await fetch('/api/session', { headers: accessHeaders(code) })
    if (!response.ok) return null
    const data = (await response.json()) as Partial<SessionState>
    current = typeof data.access === 'string' ? (data as SessionState) : null
    return current
  } catch {
    return null
  }
}

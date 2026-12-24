// Gedeelde helpers voor alle serverless endpoints.
// Bestanden in een map die met _ begint worden door Vercel niet als route gezien.

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
} as const

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })

const ACCESS_HEADER = 'x-access-code'

const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 600
// Een pincode van 4 cijfers is snel geraden; daarom na 5 fouten een kwartier dicht.
const FAILED_CODE_WINDOW_MS = 15 * 60_000
const MAX_FAILED_CODES = 5
const requestCounts = new Map<string, { count: number; resetAt: number }>()
const failedCodes = new Map<string, { count: number; resetAt: number }>()

const getClientIp = (request: Request) =>
  request.headers.get('x-real-ip') ??
  request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
  'unknown'

// Let op: dit telt per serverless instance. Het remt misbruik af, maar de
// toegangscode is de echte beveiliging.
const increment = (
  store: Map<string, { count: number; resetAt: number }>,
  key: string,
  windowMs = RATE_LIMIT_WINDOW_MS,
) => {
  const now = Date.now()
  if (store.size > 5000) {
    for (const [entryKey, entry] of store) {
      if (now > entry.resetAt) store.delete(entryKey)
    }
  }
  const existing = store.get(key)
  if (!existing || now > existing.resetAt) {
    store.set(key, { count: 1, resetAt: now + windowMs })
    return 1
  }
  existing.count += 1
  return existing.count
}

const currentCount = (
  store: Map<string, { count: number; resetAt: number }>,
  key: string,
) => {
  const entry = store.get(key)
  return entry && Date.now() <= entry.resetAt ? entry.count : 0
}

const safeEqual = (a: string, b: string) => {
  const encoder = new TextEncoder()
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  let difference = left.length ^ right.length
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ (right[index % (right.length || 1)] ?? 0)
  }
  return difference === 0
}

export type AccessState = 'ok' | 'invalid' | 'missing' | 'blocked' | 'not_configured'

export const checkAccess = (request: Request): AccessState => {
  const expected = process.env.APP_ACCESS_CODE?.trim()
  if (!expected) {
    // Zonder code staat de API alleen open in lokale ontwikkeling
    // (IMPACT_DEV wordt gezet door vite.config.ts).
    return process.env.IMPACT_DEV === '1' ? 'ok' : 'not_configured'
  }
  const ip = getClientIp(request)
  if (currentCount(failedCodes, ip) >= MAX_FAILED_CODES) return 'blocked'

  let provided = request.headers.get(ACCESS_HEADER) ?? ''
  try {
    provided = decodeURIComponent(provided)
  } catch {
    // Geen geldige encoding: dan klopt de code ook niet.
  }
  provided = provided.trim()
  if (!provided) return 'missing'
  if (safeEqual(provided, expected)) {
    failedCodes.delete(ip)
    return 'ok'
  }
  increment(failedCodes, ip, FAILED_CODE_WINDOW_MS)
  return 'invalid'
}

/** Geeft een foutresponse terug als het verzoek niet door mag, anders null. */
export const guard = (request: Request, methods: string[]) => {
  if (!methods.includes(request.method)) {
    return json(405, { error: 'Methode niet toegestaan.' })
  }
  if (increment(requestCounts, getClientIp(request)) > RATE_LIMIT_MAX_REQUESTS) {
    return json(429, { error: 'Te veel verzoeken. Wacht even en probeer opnieuw.' })
  }
  const access = checkAccess(request)
  if (access === 'ok') return null
  if (access === 'not_configured') {
    return json(503, {
      code: 'access_not_configured',
      error: 'APP_ACCESS_CODE ontbreekt op de server. Zet deze in de environment variables.',
    })
  }
  if (access === 'blocked') {
    return json(403, {
      code: 'access_blocked',
      error: 'Te vaak een verkeerde pincode. Wacht een kwartier.',
    })
  }
  return json(401, { code: 'access_denied', error: 'Toegangscode ontbreekt of klopt niet.' })
}

const failedKeys = new Map<string, { count: number; resetAt: number }>()

/** Controleert de sleutel van het online dossier. Geeft een foutresponse of null. */
export const checkDossierKey = (
  request: Request,
  hash: (value: string) => string,
  expectedHash: string,
) => {
  const ip = getClientIp(request)
  if (currentCount(failedKeys, ip) >= MAX_FAILED_CODES) {
    return json(429, {
      code: 'dossier_blocked',
      error: 'Te vaak een verkeerd wachtwoord. Wacht een kwartier.',
    })
  }
  const provided = request.headers.get('x-dossier-key') ?? ''
  if (provided && safeEqual(hash(provided), expectedHash)) {
    failedKeys.delete(ip)
    return null
  }
  increment(failedKeys, ip, FAILED_CODE_WINDOW_MS)
  return json(403, { code: 'dossier_denied', error: 'Dit wachtwoord klopt niet.' })
}

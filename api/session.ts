import { hasApiKey } from './_lib/anthropic.js'
import { checkAccess, json } from './_lib/http.js'
import { isKvkTestMode } from './_lib/kvk.js'

export const config = { runtime: 'edge' }

/** Vertelt de app of er een toegangscode nodig is en of de AI is ingesteld. */
export default async function handler(request: Request) {
  if (request.method !== 'GET') {
    return json(405, { error: 'Methode niet toegestaan.' })
  }
  const access = checkAccess(request)
  return json(200, {
    access,
    aiConfigured: access === 'ok' ? hasApiKey() : undefined,
    kvkTestMode: access === 'ok' ? isKvkTestMode() : undefined,
  })
}

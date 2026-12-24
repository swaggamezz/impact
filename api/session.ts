import { hasApiKey } from './_lib/anthropic.js'
import { hasGroqKey } from './_lib/groq.js'
import { checkAccess, json } from './_lib/http.js'
import { isKvkTestMode } from './_lib/kvk.js'

/** Vertelt de app of er een toegangscode nodig is en of de AI is ingesteld. */
async function handler(request: Request) {
  if (request.method !== 'GET') {
    return json(405, { error: 'Methode niet toegestaan.' })
  }
  const access = checkAccess(request)
  return json(200, {
    access,
    aiProvider: access === 'ok' ? (hasApiKey() ? 'claude' : hasGroqKey() ? 'groq' : 'none') : undefined,
    dossier:
      access === 'ok'
        ? Boolean(process.env.DOSSIER_KEY_HASH?.trim() && process.env.BLOB_READ_WRITE_TOKEN)
        : undefined,
    kvkTestMode: access === 'ok' ? isKvkTestMode() : undefined,
  })
}

// Node-functie op Vercel; de Edge-runtime ondersteunt de AI-SDK niet.
export default { fetch: handler }

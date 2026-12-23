import { toFile } from '@anthropic-ai/sdk'
import { FILE_ID_PATTERN, getClient, hasApiKey, toFailure } from './_lib/anthropic.js'
import { guard, json } from './_lib/http.js'

// Vercel accepteert maximaal 4,5 MB per verzoek. De app knipt grotere PDF's op.
const MAX_BYTES = 4_400_000
const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/**
 * POST: zet een (deel van een) document tijdelijk klaar voor de AI.
 * DELETE: ruimt het bestand op zodra de extractie klaar is.
 */
async function handler(request: Request) {
  const denied = guard(request, ['POST', 'DELETE'])
  if (denied) return denied
  if (!hasApiKey()) {
    return json(500, { code: 'ai_config', error: 'ANTHROPIC_API_KEY ontbreekt op de server.' })
  }

  try {
    if (request.method === 'DELETE') {
      const id = new URL(request.url, 'http://localhost').searchParams.get('id') ?? ''
      if (!FILE_ID_PATTERN.test(id)) return json(400, { error: 'Ongeldig bestand-id.' })
      await getClient().files.delete(id)
      return json(200, { ok: true })
    }

    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const extension = EXTENSIONS[type]
    if (!extension) return json(415, { error: 'Dit bestandstype wordt niet ondersteund.' })

    const bytes = await request.arrayBuffer()
    if (bytes.byteLength === 0) return json(400, { error: 'Leeg bestand.' })
    if (bytes.byteLength > MAX_BYTES) return json(413, { error: 'Bestandsdeel is te groot.' })

    // De bestandsnaam van de klant sturen we bewust niet mee. Als het opruimen
    // mislukt, verloopt het bestand vanzelf.
    const uploaded = await getClient().files.upload({
      file: await toFile(bytes, `document.${extension}`, { type }),
      expires_in_seconds: 7200,
    })
    return json(200, { fileId: uploaded.id })
  } catch (error) {
    const failure = toFailure(error)
    return json(failure.status, failure)
  }
}

// Node-functie op Vercel; de Edge-runtime ondersteunt de AI-SDK niet.
export default { fetch: handler }

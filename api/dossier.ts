import { createHash } from 'node:crypto'
import { BlobPreconditionFailedError, get, list, put } from '@vercel/blob'
import { checkDossierKey, guard, json } from './_lib/http.js'

// Vercel accepteert maximaal 4,5 MB per verzoek; het dossier komt gecomprimeerd binnen.
const MAX_BYTES = 4_300_000
const BACKUP_DAYS = 30
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

// Testversie en echte site delen dezelfde opslag, maar nooit hetzelfde dossier.
const folder = () => (process.env.VERCEL_ENV === 'production' ? 'productie' : 'test')

const hash = (value: string) => createHash('sha256').update(value).digest('hex')

// Bij grotere dossiers geeft de opslag een zwakke etag (W/"...") terug. Opslaan met
// ifMatch lukt alleen met de sterke vorm, anders lijkt elke wijziging een conflict.
const strongEtag = (etag: string) => etag.replace(/^W\//, '')

const download = async (pathname: string, etag?: string) => {
  const result = await get(pathname, {
    access: 'private',
    useCache: false,
    ...(etag ? { ifNoneMatch: etag } : {}),
  })
  if (!result) return json(404, { code: 'empty', error: 'Er is nog geen online dossier.' })
  if (result.statusCode === 304) return new Response(null, { status: 304 })
  return new Response(result.stream, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'no-store',
      'x-dossier-version': encodeURIComponent(strongEtag(result.blob.etag)),
    },
  })
}

/**
 * Bewaart het dossier dat de browser al versleuteld heeft. De server kan het
 * niet lezen: het wachtwoord verlaat de browser nooit.
 *
 * GET               huidige dossier (304 als er niets veranderd is)
 * GET ?versies=1    lijst met dagen waarvan een kopie bewaard is
 * GET ?dag=...      de kopie van die dag
 * PUT               dossier vervangen, alleen als x-dossier-version nog klopt
 */
async function handler(request: Request) {
  const denied = guard(request, ['GET', 'PUT'])
  if (denied) return denied
  const expected = process.env.DOSSIER_KEY_HASH?.trim()
  if (!expected || !process.env.BLOB_READ_WRITE_TOKEN) {
    return json(503, { code: 'dossier_config', error: 'Online opslag is niet ingesteld.' })
  }
  const refused = checkDossierKey(request, hash, expected)
  if (refused) return refused

  const url = new URL(request.url, 'http://localhost')
  let version = ''
  try {
    version = strongEtag(decodeURIComponent(request.headers.get('x-dossier-version') ?? ''))
  } catch {
    return json(400, { error: 'Ongeldige versie.' })
  }
  const current = `${folder()}/dossier.bin`

  try {
    if (request.method === 'GET') {
      if (url.searchParams.has('versies')) {
        const { blobs } = await list({ prefix: `${folder()}/kopie/`, limit: 100 })
        const days = blobs
          .map((blob) => blob.pathname.slice(-14, -4))
          .filter((day) => DAY_PATTERN.test(day))
          .sort()
          .reverse()
        return json(200, { days })
      }
      const day = url.searchParams.get('dag')
      if (day !== null) {
        if (!DAY_PATTERN.test(day)) return json(400, { error: 'Ongeldige dag.' })
        return await download(`${folder()}/kopie/${day}.bin`)
      }
      return await download(current, version)
    }

    const body = Buffer.from(await request.arrayBuffer())
    if (body.byteLength === 0) return json(400, { error: 'Leeg dossier.' })
    if (body.byteLength > MAX_BYTES) {
      return json(413, { code: 'too_large', error: 'Het dossier is te groot voor de online opslag.' })
    }

    // Eén kopie per dag, gemaakt van de stand vóór de eerste wijziging van die dag.
    if (version && request.headers.get('x-dossier-backup') === '1') {
      const previous = await get(current, { access: 'private', useCache: false })
      if (previous?.statusCode === 200) {
        const day = new Date().toISOString().slice(0, 10)
        await put(`${folder()}/kopie/${day}.bin`, previous.stream, {
          access: 'private',
          contentType: 'application/octet-stream',
          ttlDays: BACKUP_DAYS,
        }).catch(() => undefined) // Bestaat al: een ander apparaat was eerder.
      }
    }

    const saved = await put(current, body, {
      access: 'private',
      contentType: 'application/octet-stream',
      allowOverwrite: Boolean(version),
      ...(version ? { ifMatch: version } : {}),
    })
    return json(200, { version: encodeURIComponent(strongEtag(saved.etag)) })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (error instanceof BlobPreconditionFailedError || /already exists/i.test(message)) {
      return json(409, { code: 'conflict', error: 'Een ander apparaat was net eerder.' })
    }
    console.error('Dossieropslag', error instanceof Error ? error.name : 'onbekend', message.slice(0, 200))
    return json(503, { code: 'dossier_unavailable', error: 'De online opslag is even niet bereikbaar.' })
  }
}

export default { fetch: handler }

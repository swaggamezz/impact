import type { Dossier } from './mergeDossier'

const SALT = 'impact-energy-dossier-v1'
const ITERATIONS = 600_000
const IV_LENGTH = 12

export type DossierKeys = { auth: string; secret: string }

const toHex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))

/** Streepjes, spaties en hoofdletters maken niet uit bij het overtypen. */
export const normalizePassword = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Maakt van het wachtwoord twee losse sleutels: één om bij de server binnen te
 * komen en één om te versleutelen. De tweede verlaat de browser nooit.
 */
export const deriveKeys = async (password: string): Promise<DossierKeys> => {
  const encoder = new TextEncoder()
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(normalizePassword(password)),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(SALT), iterations: ITERATIONS },
      material,
      512,
    ),
  )
  return { auth: toHex(bits.slice(0, 32)), secret: toHex(bits.slice(32)) }
}

const aesKey = (secret: string) =>
  crypto.subtle.importKey('raw', fromHex(secret), 'AES-GCM', false, ['encrypt', 'decrypt'])

const pipe = async (data: Uint8Array<ArrayBuffer>, transform: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(
      new Blob([data]).stream().pipeThrough(transform as ReadableWritablePair<Uint8Array, BufferSource>),
    ).arrayBuffer(),
  )

export const encryptDossier = async (dossier: Dossier, secret: string) => {
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, ...dossier }))
  const packed = await pipe(json, new CompressionStream('gzip'))
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), packed),
  )
  const result = new Uint8Array(IV_LENGTH + sealed.length)
  result.set(iv)
  result.set(sealed, IV_LENGTH)
  return result
}

export const decryptDossier = async (data: ArrayBuffer, secret: string): Promise<Dossier> => {
  const packed = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(data, 0, IV_LENGTH) },
    await aesKey(secret),
    new Uint8Array(data, IV_LENGTH),
  )
  const json = await pipe(new Uint8Array(packed), new DecompressionStream('gzip'))
  const parsed = JSON.parse(new TextDecoder().decode(json)) as Partial<Dossier>
  if (!Array.isArray(parsed.items)) throw new Error('Onbekende indeling van het dossier.')
  return { items: parsed.items, deleted: parsed.deleted ?? {} }
}

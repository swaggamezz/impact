// Maakt een wachtwoord voor de online opslag en het controlegetal voor de server.
// Gebruik: node scripts/dossier-wachtwoord.mjs [eigen wachtwoord van minstens 20 tekens]
// Zout, herhalingen en schrijfwijze moeten gelijk blijven aan src/utils/dossierCrypto.ts.
import { createHash, randomInt, webcrypto } from 'node:crypto'

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
const group = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
const password = process.argv[2] ?? Array.from({ length: 5 }, group).join('-')
const plain = password.toLowerCase().replace(/[^a-z0-9]/g, '')
if (plain.length < 20) {
  console.error('Te kort: gebruik minstens 20 letters en cijfers.')
  process.exit(1)
}
const encoder = new TextEncoder()
const material = await webcrypto.subtle.importKey('raw', encoder.encode(plain), 'PBKDF2', false, ['deriveBits'])
const bits = Buffer.from(
  await webcrypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode('impact-energy-dossier-v1'), iterations: 600_000 },
    material,
    512,
  ),
)
const auth = bits.subarray(0, 32).toString('hex')
console.log('Wachtwoord (bewaar dit veilig):', password)
console.log('DOSSIER_KEY_HASH:', createHash('sha256').update(auth).digest('hex'))

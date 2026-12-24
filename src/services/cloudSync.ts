import { decryptDossier, deriveKeys, encryptDossier, type DossierKeys } from '../utils/dossierCrypto'
import { diffDossier, mergeDossiers, sameDossier, type Dossier } from '../utils/mergeDossier'
import { ApiError, accessHeaders, errorFromPayload } from './apiClient'
import {
  STORAGE_EVENT,
  applySyncedDossier,
  demoMode,
  getAllConnections,
  readTombstones,
  saveConnections,
} from './storageService'

const LINK_KEY = 'impact-energy.online'
// De gratis opslag heeft een maandlimiet, dus wijzigingen gaan gebundeld.
const SAVE_DELAY_MS = 4_000
const REFRESH_AFTER_MS = 3 * 60_000
const MAX_CONFLICTS = 5

type Link = DossierKeys & {
  /** Versie op de server waar deze browser op voortbouwt. */
  version: string
  /** Telt lokale wijzigingen; loopt `sent` achter, dan moet er nog iets online. */
  changes: number
  sent: number
  syncedAt: string
  backupDay: string
}
export type CloudState = {
  linked: boolean
  busy: boolean
  dirty: boolean
  error: string
  syncedAt: string
}

const isDirty = (link: Link) => link.changes !== link.sent

const readLink = (): Link | null => {
  if (demoMode) return null
  try {
    const link = JSON.parse(localStorage.getItem(LINK_KEY) ?? 'null') as Link | null
    return link?.auth && link.secret ? link : null
  } catch {
    return null
  }
}

let state: CloudState = { linked: false, busy: false, dirty: false, error: '', syncedAt: '' }
const listeners = new Set<() => void>()
const setState = (patch: Partial<CloudState>) => {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}
export const getCloudState = () => state
export const subscribeCloud = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const updateLink = (patch: Partial<Link>) => {
  const link = readLink()
  if (!link) return
  const next = { ...link, ...patch }
  localStorage.setItem(LINK_KEY, JSON.stringify(next))
  setState({ linked: true, dirty: isDirty(next), syncedAt: next.syncedAt })
}

const request = async (keys: DossierKeys, query = '', init: RequestInit = {}) => {
  let response: Response
  try {
    response = await fetch(`/api/dossier${query}`, {
      cache: 'no-store',
      ...init,
      headers: {
        ...accessHeaders(),
        'x-dossier-key': keys.auth,
        ...(init.headers as Record<string, string> | undefined),
      },
    })
  } catch {
    throw new ApiError('Geen verbinding. Je wijzigingen staan veilig in deze browser.', {
      status: 0,
      code: 'network',
    })
  }
  if (response.ok || response.status === 304) return response
  throw errorFromPayload(await response.json().catch(() => null), response.status)
}

const readLocal = async (): Promise<Dossier> => ({
  items: await getAllConnections(),
  deleted: readTombstones(),
})

const download = async (keys: DossierKeys, version = '') => {
  try {
    const response = await request(keys, '', {
      headers: version ? { 'x-dossier-version': encodeURIComponent(version) } : {},
    })
    if (response.status === 304) return { version, dossier: null }
    return {
      version: decodeURIComponent(response.headers.get('x-dossier-version') ?? ''),
      dossier: await decryptDossier(await response.arrayBuffer(), keys.secret),
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === 'empty') {
      return { version: '', dossier: { items: [], deleted: {} } as Dossier }
    }
    throw error
  }
}

const synchronize = async () => {
  for (let attempt = 1; ; attempt += 1) {
    const link = readLink()
    if (!link) return
    try {
      const remote = await download(link, link.version)
      const local = await readLocal()
      const merged = remote.dossier ? mergeDossiers(local, remote.dossier) : local
      if (remote.dossier) {
        const { save, remove } = diffDossier(local, merged)
        await applySyncedDossier(save, remove, merged.deleted, local.deleted)
      }
      let version = remote.version
      const mustSend = remote.dossier ? !sameDossier(remote.dossier, merged) : isDirty(link)
      if (mustSend) {
        const today = new Date().toISOString().slice(0, 10)
        const response = await request(link, '', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-dossier-version': encodeURIComponent(version),
            'x-dossier-backup': link.backupDay === today ? '0' : '1',
          },
          body: await encryptDossier(merged, link.secret),
        })
        version = decodeURIComponent(((await response.json()) as { version: string }).version)
        updateLink({ backupDay: today })
      }
      // Alleen wat bij de start al gewijzigd was, is nu zeker verstuurd.
      updateLink({ version, sent: link.changes, syncedAt: new Date().toISOString() })
      return
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict' && attempt < MAX_CONFLICTS) {
        updateLink({ version: '' })
        continue
      }
      throw error
    }
  }
}

let running: Promise<void> | null = null
let again = false

/** Zet deze browser en het online dossier gelijk. Fouten komen in de status. */
export const syncNow = (): Promise<void> => {
  if (running) {
    again = true
    return running
  }
  if (!readLink()) return Promise.resolve()
  setState({ busy: true, error: '' })
  running = (async () => {
    try {
      do {
        again = false
        // Tabbladen delen dezelfde opslag; laat er maar één tegelijk werken.
        if (navigator.locks) await navigator.locks.request(LINK_KEY, synchronize)
        else await synchronize()
      } while (again)
    } catch (error) {
      setState({
        error: error instanceof ApiError ? error.message : 'Gelijk zetten is niet gelukt.',
      })
    } finally {
      running = null
      setState({ busy: false })
    }
  })()
  return running
}

export const linkCloud = async (password: string) => {
  const keys = await deriveKeys(password)
  // Klopt het wachtwoord niet, dan stopt het hier en verandert er niets.
  await download(keys)
  const link: Link = { ...keys, version: '', changes: 1, sent: 0, syncedAt: '', backupDay: '' }
  localStorage.setItem(LINK_KEY, JSON.stringify(link))
  setState({ linked: true, dirty: true, error: '' })
  await syncNow()
}

export const unlinkCloud = () => {
  localStorage.removeItem(LINK_KEY)
  setState({ linked: false, dirty: false, error: '', syncedAt: '' })
}

export const listVersions = async (): Promise<string[]> => {
  const link = readLink()
  if (!link) return []
  return ((await (await request(link, '?versies=1')).json()) as { days: string[] }).days
}

/** Zet aansluitingen van die dag terug. Wat er later bij is gekomen, blijft staan. */
export const restoreVersion = async (day: string) => {
  const link = readLink()
  if (!link) return 0
  const response = await request(link, `?dag=${encodeURIComponent(day)}`)
  const { items } = await decryptDossier(await response.arrayBuffer(), link.secret)
  await saveConnections(items)
  await syncNow()
  return items.length
}

/** Start het automatisch gelijk zetten. Geeft een functie terug om te stoppen. */
export const startCloudSync = () => {
  const link = readLink()
  if (demoMode) return () => undefined
  if (link) setState({ linked: true, dirty: isDirty(link), syncedAt: link.syncedAt })
  let timer: ReturnType<typeof setTimeout> | undefined
  const onChange = (event: Event) => {
    const current = readLink()
    if ((event as CustomEvent).detail !== 'user' || !current) return
    updateLink({ changes: current.changes + 1 })
    clearTimeout(timer)
    timer = setTimeout(() => void syncNow(), SAVE_DELAY_MS)
  }
  const onVisible = () => {
    const current = readLink()
    if (!current) return
    if (document.visibilityState === 'hidden') {
      // Weggaan met wijzigingen: niet wachten op de timer.
      if (isDirty(current)) void syncNow()
      return
    }
    if (isDirty(current) || Date.now() - Date.parse(current.syncedAt || '1970-01-01') > REFRESH_AFTER_MS) {
      void syncNow()
    }
  }
  const onOnline = () => void syncNow()
  window.addEventListener(STORAGE_EVENT, onChange)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)
  void syncNow()
  return () => {
    clearTimeout(timer)
    window.removeEventListener(STORAGE_EVENT, onChange)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', onOnline)
  }
}

import { useState, useSyncExternalStore } from 'react'
import { Cloud, CloudOff, History, RefreshCw, Unlink } from 'lucide-react'
import { ApiError, currentSession } from '../services/apiClient'
import {
  getCloudState,
  linkCloud,
  listVersions,
  restoreVersion,
  subscribeCloud,
  syncNow,
  unlinkCloud,
} from '../services/cloudSync'

const formatDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })
const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Dat is niet gelukt. Probeer het opnieuw.'

export function CloudStorage() {
  const cloud = useSyncExternalStore(subscribeCloud, getCloudState)
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [days, setDays] = useState<string[] | null>(null)
  if (!currentSession()?.dossier && !cloud.linked) return null

  async function run(action: () => Promise<string>) {
    setBusy(true)
    setNotice('')
    try {
      setNotice(await action())
    } catch (error) {
      setNotice(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel mt-6" aria-label="Online opslag">
      <div className="flex flex-wrap items-center gap-4">
        <span className={'tile ' + (cloud.linked ? 'mint' : 'blue')}>
          {cloud.error ? <CloudOff size={23} /> : <Cloud size={23} />}
        </span>
        <div className="flex-1 min-w-[210px]">
          <h3>Online opslag</h3>
          <p className="text-sm mt-1" role="status">
            {!cloud.linked
              ? 'Open je dossier ook op je telefoon of een andere computer.'
              : cloud.error
                ? cloud.error
                : cloud.busy
                  ? 'Bezig met gelijk zetten…'
                  : cloud.dirty
                    ? 'Wijzigingen worden zo opgeslagen.'
                    : `Bijgewerkt op ${formatTime(cloud.syncedAt)}.`}
          </p>
        </div>
        {cloud.linked ? (
          <button
            className="btn-secondary row !gap-2"
            disabled={cloud.busy}
            onClick={() => void syncNow()}
          >
            <RefreshCw size={16} /> Nu gelijk zetten
          </button>
        ) : (
          !open && (
            <button className="btn-secondary" onClick={() => setOpen(true)}>
              Aanzetten
            </button>
          )
        )}
      </div>

      {!cloud.linked && open && (
        <form
          className="mt-5 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              await linkCloud(password)
              setPassword('')
              setOpen(false)
              return ''
            })
          }}
        >
          <label className="grid gap-1 text-sm font-semibold" htmlFor="dossier-password">
            Wachtwoord van de online opslag
            <input
              id="dossier-password"
              className="field"
              type="password"
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <p className="text-sm">
            Dit is niet je pincode. Aansluitingen op dit apparaat worden samengevoegd met wat er al
            online staat. Zet dit alleen aan op een apparaat dat je vertrouwt.
          </p>
          <div className="row">
            <button className="btn-primary" disabled={busy || !password.trim()}>
              {busy ? 'Controleren…' : 'Online opslag openen'}
            </button>
            <button type="button" className="quiet !mt-0" onClick={() => setOpen(false)}>
              Annuleren
            </button>
          </div>
        </form>
      )}

      {cloud.linked && (
        <div className="mt-4 flex flex-wrap gap-x-5 border-t pt-2">
          <button
            className="textlink text-sm"
            disabled={busy}
            aria-expanded={days !== null}
            onClick={() =>
              days
                ? setDays(null)
                : void run(async () => {
                    setDays(await listVersions())
                    return ''
                  })
            }
          >
            <History size={16} /> Eerdere versies
          </button>
          <button
            className="textlink text-sm"
            onClick={() => {
              if (
                confirm(
                  cloud.dirty || cloud.error
                    ? 'Niet alles staat al online. Toch loskoppelen? Je dossier blijft wel op dit apparaat staan.'
                    : 'Dit apparaat loskoppelen? Je dossier blijft online en op dit apparaat staan.',
                )
              ) {
                unlinkCloud()
                setDays(null)
                setNotice('')
              }
            }}
          >
            <Unlink size={16} /> Loskoppelen
          </button>
        </div>
      )}
      {cloud.linked && days && (
        <div className="mt-2 grid gap-2">
          <p className="text-sm">
            Per dag dat je iets wijzigt, bewaren we de stand van daarvoor, 30 dagen lang.
          </p>
          {days.length === 0 && <p className="text-sm font-semibold">Er is nog geen eerdere versie.</p>}
          {days.map((day) => (
            <div key={day} className="row justify-between border rounded-xl px-4 py-1">
              <span className="text-sm">Stand vóór de wijzigingen van {formatDay(day)}</span>
              <button
                className="textlink text-sm"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      'Deze versie terugzetten? Gewiste of gewijzigde aansluitingen krijgen hun oude gegevens terug. Nieuwere aansluitingen blijven staan.',
                    )
                  )
                    void run(async () => `${await restoreVersion(day)} aansluitingen teruggezet.`)
                }}
              >
                Terugzetten
              </button>
            </div>
          ))}
        </div>
      )}
      {notice && (
        <p role="alert" className="text-sm font-semibold mt-3">
          {notice}
        </p>
      )}
    </section>
  )
}

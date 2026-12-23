import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { LockKeyhole } from 'lucide-react'
import {
  getAccessCode,
  getSession,
  setAccessCode,
  type SessionState,
} from '../services/apiClient'

const PIN_LENGTH = 4
type GateState = 'loading' | 'offline' | SessionState['access']

const messages: Partial<Record<GateState, string>> = {
  invalid: 'Deze pincode klopt niet.',
  blocked: 'Te vaak een verkeerde pincode. Probeer het over een kwartier opnieuw.',
  offline: 'Geen verbinding met de server. Controleer je internet en probeer het opnieuw.',
}

/** Laat de app pas zien als de server de pincode heeft goedgekeurd. */
export const AccessGate = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<GateState>('loading')
  const [pin, setPin] = useState('')
  const [checking, setChecking] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const apply = useCallback((session: SessionState | null) => {
    // Zonder internet blijft het dossier bruikbaar op een apparaat dat al is ontgrendeld.
    if (!session) return setState(getAccessCode() ? 'ok' : 'offline')
    if (session.access === 'invalid') setAccessCode('')
    setState(session.access)
  }, [])

  useEffect(() => {
    let active = true
    void getSession().then((session) => {
      if (active) apply(session)
    })
    return () => {
      active = false
    }
  }, [apply])

  const check = async (value: string) => {
    if (checking || value.length !== PIN_LENGTH) return
    setChecking(true)
    const session = await getSession(value)
    if (session?.access === 'ok') setAccessCode(value)
    apply(session)
    setPin('')
    setChecking(false)
    requestAnimationFrame(() => input.current?.focus())
  }

  if (state === 'ok') return children

  return (
    <main className="min-h-dvh grid place-items-center p-5">
      <section className="panel w-full max-w-sm text-center">
        <img
          className="brand mx-auto mb-7"
          src="/impactenergy-logo-header-full.png"
          alt="Impact Energy"
        />
        {state === 'loading' ? (
          <p role="status">Even laden…</p>
        ) : state === 'not_configured' ? (
          <>
            <h1 className="!text-2xl">Nog niet ingesteld</h1>
            <p className="mt-2">
              Zet <code>APP_ACCESS_CODE</code> in de instellingen van de server en
              publiceer de app opnieuw.
            </p>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void check(pin)
            }}
          >
            <span className="tile mint mx-auto mb-4">
              <LockKeyhole size={22} />
            </span>
            <h1 className="!text-2xl">Vul je pincode in</h1>
            <p id="pin-help" className="mt-1">
              De 4 cijfers die je van Impact Energy hebt gekregen.
            </p>
            <input
              ref={input}
              id="access-code"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={PIN_LENGTH}
              aria-label="Pincode"
              aria-describedby="pin-help"
              value={pin}
              readOnly={checking}
              onChange={(event) => {
                const value = event.target.value.replace(/\D/g, '')
                setPin(value)
                if (value.length === PIN_LENGTH) void check(value)
              }}
              className="field text-center !text-2xl tracking-[0.6em] mt-5"
            />
            <p role="alert" className="min-h-6 mt-2 text-sm !text-red-700">
              {!checking && messages[state]}
            </p>
            <button
              className="btn-primary w-full mt-1"
              disabled={checking || pin.length !== PIN_LENGTH}
            >
              {checking ? 'Controleren…' : 'Openen'}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { getSession, setAccessCode, type SessionState } from '../services/apiClient'
import { isAiEnabled } from '../services/extractionConfig'

type GateState = 'loading' | 'open' | SessionState['access']

export const AccessGate = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<GateState>('loading')
  const [aiMissing, setAiMissing] = useState(false)
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)

  const applySession = (session: SessionState | null) => {
    // Zonder server (statische hosting) is er niets om af te schermen.
    setState(!session || session.access === 'ok' ? 'open' : session.access)
    setAiMissing(isAiEnabled() && (!session || session.aiProvider === 'none'))
  }

  useEffect(() => {
    let active = true
    void getSession().then((session) => {
      if (active) applySession(session)
    })
    return () => {
      active = false
    }
  }, [])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = code.trim()
    if (!trimmed) return
    setChecking(true)
    const session = await getSession(trimmed)
    if (session?.access === 'ok') setAccessCode(trimmed)
    applySession(session)
    setChecking(false)
  }

  if (state === 'loading') {
    return <p className="p-6 text-sm text-slate-500">Laden...</p>
  }

  if (state === 'not_configured') {
    return (
      <section className="mx-auto max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900 shadow-sm">
        <h2 className="text-lg font-semibold">De app is nog niet ingesteld</h2>
        <p className="mt-2">
          Zet <code>APP_ACCESS_CODE</code> in de environment variables van de server en
          publiceer de app opnieuw. Zonder code zou iedereen op jouw kosten documenten kunnen
          verwerken.
        </p>
      </section>
    )
  }

  if (state !== 'open') {
    return (
      <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Toegangscode</h2>
        <p className="mt-1 text-sm text-slate-600">
          Vul de code in die je van Impact Energy hebt gekregen.
        </p>
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <label htmlFor="access-code" className="sr-only">
            Toegangscode
          </label>
          <input
            id="access-code"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
          {state === 'invalid' && (
            <p role="alert" className="text-sm text-red-600">
              Deze code klopt niet.
            </p>
          )}
          {state === 'blocked' && (
            <p role="alert" className="text-sm text-red-600">
              Te vaak een verkeerde code. Wacht een minuut en probeer het opnieuw.
            </p>
          )}
          <button type="submit" disabled={checking || !code.trim()} className="btn-primary w-full">
            {checking ? 'Controleren...' : 'Verder'}
          </button>
        </form>
      </section>
    )
  }

  return (
    <>
      {aiMissing && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Documenten lezen met AI is nog niet ingesteld op de server (<code>ANTHROPIC_API_KEY</code> of{' '}
          <code>GROQ_API_KEY</code>). Excel, CSV en handmatig invoeren werken wel.
        </div>
      )}
      {children}
    </>
  )
}

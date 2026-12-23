import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ConnectionForm } from '../components/ConnectionForm'
import { useReview } from '../contexts/reviewContext'
import type { ConnectionDraft } from '../models/connection'
import { getSession } from '../services/apiClient'
import { buildKvkPatch, fillFromKvk } from '../services/kvkMapping'
import { getKvkProfile } from '../services/kvkService'
import { getAllConnections, saveConnections } from '../services/storageService'
import type { KvkProfile } from '../types/kvk'
import { applyFieldChange } from '../utils/editConnection'
import { mergeByEan, mergeConnection } from '../utils/mergeConnections'
import { isValidKvk, validateConnection } from '../utils/validation'

type KvkLookup = { status: 'loading' | 'applied' | 'error'; profile?: KvkProfile }

const kvkKey = (value?: string) => (value ?? '').replace(/\s+/g, '')
const eanKey = (value?: string) => (value ?? '').replace(/\D/g, '')

const kvkPatchFor = (profile: KvkProfile) =>
  buildKvkPatch(profile, profile.signatories.length === 1 ? profile.signatories[0] : undefined)

export const ReviewPage = () => {
  const {
    connections: pendingConnections,
    report,
    setPendingConnections,
    clearPending,
  } = useReview()
  const navigate = useNavigate()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [kvkTestMode, setKvkTestMode] = useState<boolean | null>(null)
  const [kvkLookups, setKvkLookups] = useState<Record<string, KvkLookup>>({})
  const requestedKvk = useRef(new Set<string>())
  const unmountRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const requested = requestedKvk.current
    unmountRef.current = controller
    void getSession().then((session) => {
      if (!controller.signal.aborted) setKvkTestMode(session?.kvkTestMode ?? false)
    })
    return () => {
      controller.abort()
      requested.clear()
    }
  }, [])

  // Eén opzoeking per KvK-nummer. Wijzigingen in het formulier breken niets af.
  // In testmodus kent de KvK alleen verzonnen bedrijven, dus dan zoeken we niet.
  useEffect(() => {
    const signal = unmountRef.current?.signal
    if (kvkTestMode !== false || !signal) return
    const numbers = [...new Set(pendingConnections.map((item) => kvkKey(item.kvkNumber)))].filter(
      (number) => isValidKvk(number) && !requestedKvk.current.has(number),
    )
    for (const number of numbers) requestedKvk.current.add(number)
    const run = async () => {
      for (const number of numbers) {
        if (signal.aborted) return
        setKvkLookups((prev) => ({ ...prev, [number]: { status: 'loading' } }))
        try {
          const profile = await getKvkProfile(number, signal)
          if (signal.aborted) return
          const patch = kvkPatchFor(profile)
          setPendingConnections((prev) =>
            prev.map((item) => (kvkKey(item.kvkNumber) === number ? fillFromKvk(item, patch) : item)),
          )
          setKvkLookups((prev) => ({ ...prev, [number]: { status: 'applied', profile } }))
        } catch {
          if (signal.aborted) return
          setKvkLookups((prev) => ({ ...prev, [number]: { status: 'error' } }))
        }
      }
    }
    void run()
  }, [pendingConnections, kvkTestMode, setPendingConnections])

  const selectedConnection =
    pendingConnections.find((connection) => connection.id === selectedId) ?? pendingConnections[0]

  const incompleteCount = useMemo(
    () =>
      pendingConnections.filter(
        (connection) => Object.keys(validateConnection(connection)).length > 0,
      ).length,
    [pendingConnections],
  )

  const usedKvkNumbers = [...new Set(pendingConnections.map((item) => kvkKey(item.kvkNumber)))]
  const kvkApplied = usedKvkNumbers.filter((number) => kvkLookups[number]?.status === 'applied')
  const kvkFailed = usedKvkNumbers.filter((number) => kvkLookups[number]?.status === 'error')

  const handleChange = (id: string, field: keyof ConnectionDraft, value: string | boolean) => {
    // Een KvK-nummer dat al is opgezocht, vullen we meteen aan.
    const profile =
      field === 'kvkNumber' && typeof value === 'string'
        ? kvkLookups[kvkKey(value)]?.profile
        : undefined
    setPendingConnections((prev) =>
      prev.map((connection) => {
        if (connection.id !== id) return connection
        const next = applyFieldChange(connection, field, value)
        return profile ? fillFromKvk(next, kvkPatchFor(profile)) : next
      }),
    )
  }

  const handleRemove = (id: string) => {
    const index = pendingConnections.findIndex((connection) => connection.id === id)
    const next = pendingConnections.filter((connection) => connection.id !== id)
    setPendingConnections(next)
    setSelectedId(next[Math.min(index, next.length - 1)]?.id ?? null)
  }

  const handleClear = () => {
    if (window.confirm('Alle gevonden aansluitingen verwijderen? Dit kun je niet terugdraaien.')) {
      clearPending()
    }
  }

  const handleSaveAll = async () => {
    if (pendingConnections.length === 0 || saving) return
    if (incompleteCount > 0) {
      const proceed = window.confirm(
        `${incompleteCount} aansluiting${
          incompleteCount === 1 ? '' : 'en'
        } ${incompleteCount === 1 ? 'is' : 'zijn'} nog incompleet. Toch opslaan in overzicht?`,
      )
      if (!proceed) return
    }
    setSaving(true)
    setSaveError('')
    try {
      const existingByEan = new Map(
        (await getAllConnections())
          .filter((item) => eanKey(item.eanCode).length === 18)
          .map((item) => [eanKey(item.eanCode), item]),
      )
      const reviewed = mergeByEan(pendingConnections).connections
      const known = reviewed.filter((item) => existingByEan.has(eanKey(item.eanCode)))
      if (
        known.length > 0 &&
        !window.confirm(
          `${known.length} EAN-code${known.length === 1 ? ' staat' : 's staan'} al in het overzicht. Die aansluiting${
            known.length === 1 ? '' : 'en'
          } bijwerken met deze gegevens?`,
        )
      ) {
        return
      }
      await saveConnections(
        reviewed.map((item) => {
          const existing = existingByEan.get(eanKey(item.eanCode))
          return existing
            ? { ...mergeConnection(item, existing), id: existing.id, createdAt: existing.createdAt }
            : item
        }),
      )
      clearPending()
      navigate('/connections')
    } catch {
      setSaveError('Opslaan is mislukt. Je gegevens staan hier nog; probeer het opnieuw.')
    } finally {
      setSaving(false)
    }
  }

  if (pendingConnections.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-sm">
        <h2 className="text-lg font-semibold">Geen detecties om te controleren</h2>
        <p className="mt-2 text-sm text-slate-600">
          Start eerst een detectie vanuit foto, PDF of Excel.
        </p>
        <Link
          to="/upload"
          className="btn-primary mt-4"
        >
          Naar upload
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Controleer de gegevens</h2>
            <p className="mt-1 text-sm text-slate-600">
              {pendingConnections.length} aansluiting
              {pendingConnections.length === 1 ? '' : 'en'} uit detectie.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/upload"
              className="btn-secondary text-xs"
            >
              Terug naar upload
            </Link>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving}
              className="btn-primary text-xs disabled:cursor-not-allowed"
            >
              {saving ? 'Opslaan...' : 'Opslaan in overzicht'}
            </button>
          </div>
        </div>
        {incompleteCount > 0 && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {incompleteCount} aansluiting
            {incompleteCount === 1 ? '' : 'en'} missen verplichte velden.
          </div>
        )}
        {saveError && (
          <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {saveError}
          </p>
        )}
        {kvkApplied.length > 0 && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <p className="font-semibold">Lege bedrijfsgegevens zijn aangevuld vanuit de KvK.</p>
            <ul className="mt-1 space-y-1 text-xs">
              {kvkApplied.map((number) => {
                const profile = kvkLookups[number].profile
                return (
                  <li key={number}>
                    {profile?.legalName || profile?.tradeName || 'Bedrijf'} (KvK {number})
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        {kvkFailed.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Niet gevonden bij de KvK: {kvkFailed.join(', ')}. Controleer het nummer of vul de
            bedrijfsgegevens zelf in.
          </div>
        )}
        {kvkTestMode && (
          <p className="mt-4 text-xs text-slate-500">
            De KvK-koppeling staat in testmodus. Bedrijfsgegevens worden niet automatisch aangevuld.
          </p>
        )}
        {report?.warnings?.length ? (
          <ul className="mt-4 list-disc space-y-1 rounded-xl border border-amber-200 bg-amber-50 py-3 pl-8 pr-4 text-sm text-amber-900">
            {report.warnings.map((warning, index) => (
              <li key={`warning-${index}-${warning}`}>{warning}</li>
            ))}
          </ul>
        ) : null}
        {report?.errors?.length ? (
          <ul className="mt-3 space-y-2 text-sm text-red-600">
            {report.errors.map((error, index) => (
              <li key={`error-${index}-${error}`}>{error}</li>
            ))}
          </ul>
        ) : null}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-600">
            Uit foto's: {report?.bySource.photo ?? 0}
          </div>
          <div className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-600">
            Uit PDF's: {report?.bySource.pdf ?? 0}
          </div>
          <div className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-600">
            Uit Excel/Word: {report?.bySource.excel ?? 0}
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr,2fr]">
        <aside className="self-start rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="px-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Aansluitingen
          </p>
          <div className="mt-3 max-h-[70vh] space-y-2 overflow-y-auto">
            {pendingConnections.map((connection, index) => {
              const errors = validateConnection(connection)
              const errorCount = Object.keys(errors).length
              const active = connection.id === selectedConnection?.id
              const checkCount = (connection.uncertainFields ?? []).filter(
                (field) => connection[field as keyof ConnectionDraft],
              ).length
              return (
                <button
                  key={connection.id}
                  type="button"
                  onClick={() => setSelectedId(connection.id)}
                  className={`flex w-full flex-col gap-1 rounded-xl border px-4 py-3 text-left text-sm transition ${
                    active
                      ? 'border-[var(--impact-blue)] bg-[var(--impact-blue)] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <span className="font-semibold">
                    {index + 1}. {connection.product === 'Onbekend' ? 'Aansluiting' : connection.product}
                  </span>
                  <span className={active ? 'text-white/80' : 'text-slate-500'}>
                    {[connection.deliveryStreet, connection.deliveryHouseNumber, connection.deliveryCity]
                      .filter(Boolean)
                      .join(' ') ||
                      connection.tenaamstelling ||
                      'Adres onbekend'}
                  </span>
                  <span className={`text-xs ${active ? 'text-white/80' : 'text-slate-500'}`}>
                    {connection.eanCode || 'Geen EAN'}
                  </span>
                  {errorCount > 0 ? (
                    <span className={`text-xs font-semibold ${active ? 'text-amber-200' : 'text-amber-700'}`}>
                      {errorCount} veld{errorCount === 1 ? '' : 'en'} invullen
                    </span>
                  ) : (
                    <span className={`text-xs font-semibold ${active ? 'text-emerald-200' : 'text-emerald-700'}`}>
                      Compleet
                    </span>
                  )}
                  {checkCount > 0 && (
                    <span className={`text-xs font-semibold ${active ? 'text-red-200' : 'text-red-700'}`}>
                      {checkCount} onzeker
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            onClick={handleClear}
            className="btn-secondary mt-4 w-full text-xs"
          >
            Verwijder alle detecties
          </button>
        </aside>

        <section className="space-y-4">
          {selectedConnection ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    {selectedConnection.tenaamstelling || 'Aansluiting bewerken'}
                  </p>
                  <p className="text-xs text-slate-500">
                    EAN: {selectedConnection.eanCode || 'Onbekend'}
                  </p>
                  {selectedConnection.origin && (
                    <p className="mt-1 text-xs text-slate-500">Bron: {selectedConnection.origin}</p>
                  )}
                  {selectedConnection.evidence && (
                    <p className="mt-1 text-xs text-slate-500">
                      Gelezen tekst: "{selectedConnection.evidence}"
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleRemove(selectedConnection.id)}
                  className="rounded-full border border-red-200 px-3 py-1 text-xs font-semibold text-red-600 transition hover:border-red-300"
                >
                  Verwijder aansluiting
                </button>
              </div>
              <ConnectionForm
                key={selectedConnection.id}
                value={selectedConnection}
                errors={validateConnection(selectedConnection)}
                showErrors
                onChange={(field, value) =>
                  handleChange(selectedConnection.id, field, value)
                }
              />
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
              Selecteer een aansluiting om te bewerken.
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

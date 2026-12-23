import { currentSession } from '../services/apiClient'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getKvkProfile, searchKvk } from '../services/kvkService'
import type {
  KvkProfile,
  KvkSearchItem,
  KvkSignatory,
  KvkAddress,
} from '../types/kvk'

type Step = 'search' | 'preview'

type Props = {
  onApply: (profile: KvkProfile, signatory?: KvkSignatory) => void
}

const formatAddress = (address?: KvkAddress) => {
  if (!address) return '-'
  const parts = [address.street, address.houseNumber, address.addition].filter(
    Boolean,
  )
  const line1 = parts.join(' ')
  const line2 = [address.postcode, address.city].filter(Boolean).join(' ')
  if (!line1 && !line2) return '-'
  if (!line2) return line1
  if (!line1) return line2
  return `${line1}, ${line2}`
}

const pickPrimaryAddress = (profile?: KvkProfile) =>
  profile?.postalAddress ?? profile?.mainVisitingAddress

export const KvkLookupWizard = ({ onApply }: Props) => {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>('search')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<KvkSearchItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedProfile, setSelectedProfile] = useState<KvkProfile | null>(
    null,
  )
  const [profileError, setProfileError] = useState<string | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [successHint, setSuccessHint] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const debounceRef = useRef<number | undefined>(undefined)

  const signatories = selectedProfile?.signatories ?? []
  const primarySignatory = signatories[0]

  useEffect(() => {
    if (!open) return

    const trimmed = query.trim()
    if (!trimmed) {
      setLoading(false)
      setResults([])
      setError(null)
      return
    }

    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current)
    }
    abortRef.current?.abort()

    const controller = new AbortController()
    abortRef.current = controller
    setResults([])
    setLoading(true)
    setError(null)

    debounceRef.current = window.setTimeout(async () => {
      try {
        const items = await searchKvk(trimmed, controller.signal)
        setResults(items.slice(0, 10))
        setLoading(false)
      } catch (err) {
        if ((err as DOMException).name === 'AbortError') return
        setError('Zoeken mislukt. Probeer het opnieuw.')
        setLoading(false)
      }
    }, 400)

    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current)
      }
      controller.abort()
    }
  }, [open, query])

  const handleSelect = async (item: KvkSearchItem) => {
    if (!item.kvkNumber) return
    setStep('preview')
    setProfileLoading(true)
    setProfileError(null)
    setSelectedProfile(null)
    setSuccessHint(null)
    try {
      const profile = await getKvkProfile(
        item.kvkNumber,
        undefined,
        item.vestigingsNumber,
      )
      setSelectedProfile(profile)
    } catch {
      setProfileError('KVK-profiel ophalen mislukt.')
    } finally {
      setProfileLoading(false)
    }
  }

  const handleApply = () => {
    if (!selectedProfile) return
    onApply(selectedProfile, primarySignatory)
    setOpen(false)
    setStep('search')
    setSuccessHint(
      'Gegevens automatisch ingevuld via KVK - je kunt dit aanpassen.',
    )
  }

  const hintVisible = useMemo(
    () => successHint && successHint.trim().length > 0,
    [successHint],
  )

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">
            Afsluiter via KVK
          </h3>
          <p className="text-xs text-slate-600">
            {currentSession()?.kvkTestMode
              ? 'Testversie met fictieve bedrijven.'
              : 'Zoek je bedrijf en vul de gegevens automatisch in.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen((prev) => !prev)
            setStep('search')
            setSelectedProfile(null)
            setSuccessHint(null)
          }}
          className="rounded-full border border-slate-300 px-3 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-slate-400"
        >
          {open ? 'Sluiten' : 'Bedrijf zoeken via KVK (optioneel)'}
        </button>
      </div>

      {!open && hintVisible && (
        <p role="status" className="text-sm text-emerald-700 mt-2">
          {successHint}
        </p>
      )}
      {open && (
        <div className="mt-4 space-y-4">
          {step === 'search' && (
            <>
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Zoek op bedrijfsnaam of KVK-nummer..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-200"
              />
              {loading && <p className="text-xs text-slate-500">Zoeken...</p>}
              {!loading && error && (
                <p className="text-xs text-red-600">{error}</p>
              )}
              {!loading && !error && query.trim() && results.length === 0 && (
                <p className="text-xs text-slate-500">Geen resultaten.</p>
              )}
              {results.length > 0 && (
                <ul className="space-y-2">
                  {results.map((item) => (
                    <li
                      key={`${item.kvkNumber}-${item.vestigingsNumber ?? item.name}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelect(item)}
                        className="flex w-full flex-col rounded-xl border border-slate-200 bg-white px-4 py-2 text-left text-xs transition hover:border-slate-300"
                      >
                        <span className="font-semibold text-slate-800">
                          {item.name || 'Onbekend bedrijf'}
                        </span>
                        <span className="text-slate-500">
                          KvK {item.kvkNumber || '-'}
                          {item.city ? ` - ${item.city}` : ''}
                          {item.active === 'inactive' && ' · Niet actief'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {step === 'preview' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
              {profileLoading && (
                <p className="text-slate-500">Gegevens ophalen...</p>
              )}
              {!profileLoading && profileError && (
                <p className="text-red-600">{profileError}</p>
              )}
              {!profileLoading && selectedProfile && (
                <>
                  <div className="space-y-1">
                    <p className="font-semibold text-slate-800">
                      {selectedProfile.legalName || 'Bedrijfsnaam'}
                    </p>
                    <p className="text-slate-500">
                      KvK {selectedProfile.kvkNumber}
                      {selectedProfile.companyActive === 'inactive' && ' · Niet actief'}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-slate-500">Adres</p>
                    <p className="text-slate-800">
                      {formatAddress(pickPrimaryAddress(selectedProfile))}
                    </p>
                  </div>
                  {primarySignatory?.name && (
                    <div className="space-y-1">
                      <p className="text-slate-500">Tekenbevoegde</p>
                      <p className="text-slate-800">
                        {primarySignatory.name}
                        {primarySignatory.role
                          ? ` (${primarySignatory.role})`
                          : ''}
                      </p>
                    </div>
                  )}
                  {hintVisible && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">
                      {successHint}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={handleApply}
                      className="btn-primary text-xs"
                      disabled={!selectedProfile}
                    >
                      Vul gegevens in
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

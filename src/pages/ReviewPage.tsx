import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import { CompanyFill } from '../components/CompanyFill'
import { ConnectionForm } from '../components/ConnectionForm'
import { useReview } from '../contexts/reviewContext'
import { useConnections } from '../hooks/useConnections'
import { currentSession } from '../services/apiClient'
import { buildKvkPatch, fillFromKvk } from '../services/kvkMapping'
import { getKvkProfile } from '../services/kvkService'
import {
  demoMode,
  getAllConnections,
  saveConnections,
} from '../services/storageService'
import { applyFieldChange } from '../utils/editConnection'
import { mergeByEan, mergeConnection } from '../utils/mergeConnections'
import { validateConnection, isValidKvk } from '../utils/validation'
import { address, eanKey, missing, splitDuplicates } from '../utils/dossier'

const kvkKey = (value?: string) => (value ?? '').replace(/\s/g, '')

/** Vult lege velden aan uit de KVK. Wat er op het document staat blijft staan. */
function useAutofill() {
  const { connections, setPendingConnections } = useReview()
  const [messages, setMessages] = useState<Record<string, string>>({})
  const requested = useRef(new Set<string>())
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    const current = new AbortController()
    const numbers = requested.current
    controller.current = current
    return () => {
      current.abort()
      numbers.clear()
    }
  }, [])
  useEffect(() => {
    const signal = controller.current?.signal
    // De testomgeving kent alleen verzonnen bedrijven; dan niet vanzelf zoeken.
    if (!signal || demoMode || currentSession()?.kvkTestMode !== false) return
    const queue = [
      ...new Set(
        connections
          .filter((c) => !c.kvkChecked)
          .map((c) => kvkKey(c.kvkNumber)),
      ),
    ].filter((n) => isValidKvk(n) && !requested.current.has(n))
    for (const number of queue) requested.current.add(number)
    void (async () => {
      for (const number of queue) {
        let message =
          'KVK gevonden. Lege velden zijn aangevuld; controleer ze even.'
        try {
          const profile = await getKvkProfile(number, signal)
          const patch = buildKvkPatch(
            profile,
            profile.signatories.length === 1
              ? profile.signatories[0]
              : undefined,
          )
          if (signal.aborted) return
          setPendingConnections((prev) =>
            prev.map((c) =>
              kvkKey(c.kvkNumber) === number ? fillFromKvk(c, patch) : c,
            ),
          )
        } catch {
          message = 'KVK niet kunnen ophalen. Vul de gegevens handmatig in.'
        }
        if (signal.aborted) return
        setMessages((prev) => ({ ...prev, [number]: message }))
      }
    })()
  }, [connections, setPendingConnections])
  return messages
}
export function ReviewPage() {
  const {
    connections: items,
    setPendingConnections,
    report,
    clearPending,
  } = useReview()
  const { connections: existing } = useConnections()
  const messages = useAutofill()
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const { duplicates } = splitDuplicates(items, existing)
  const incomplete = items.filter(missing)
  const rows =
    filter && incomplete.length
      ? items.filter((c) => missing(c) || c.id === selected)
      : items
  const current = rows.find((c) => c.id === selected) ?? rows[0] ?? items[0]
  const index = rows.indexOf(current)
  async function save() {
    if (saving) return
    setSaving(true)
    try {
      const saved = new Map(
        (await getAllConnections())
          .filter(eanKey)
          .map((c) => [eanKey(c), c] as const),
      )
      const reviewed = mergeByEan(items).connections
      const known = reviewed.filter((c) => saved.has(eanKey(c))).length
      if (
        known &&
        !confirm(
          known +
            (known === 1 ? ' aansluiting staat' : ' aansluitingen staan') +
            ' al in je dossier. Bijwerken met deze gegevens?',
        )
      )
        return
      const count = reviewed.filter(missing).length
      if (count && !confirm(count + ' incompleet. Toch opslaan?')) return
      await saveConnections(
        reviewed.map((c) => {
          const old = saved.get(eanKey(c))
          return old
            ? {
                ...mergeConnection(c, old),
                id: old.id,
                createdAt: old.createdAt,
              }
            : c
        }),
      )
      clearPending()
      navigate('/connections')
    } catch {
      setError('Opslaan mislukt. Probeer het opnieuw.')
    } finally {
      setSaving(false)
    }
  }
  if (!current)
    return (
      <div className="panel empty">
        <h2>Alles gecontroleerd</h2>
        <Link to="/upload" className="btn-primary mx-auto mt-4 w-fit">
          Documenten uploaden
        </Link>
      </div>
    )
  const message = messages[kvkKey(current.kvkNumber)]
  return (
    <>
      <div className="toolbar">
        <div>
          <h1>Controleer je gegevens</h1>
          <p>
            {items.length} gevonden · {incomplete.length} incompleet
          </p>
        </div>
        <button
          className="quiet danger"
          onClick={() => {
            if (
              confirm(
                'Alle gevonden aansluitingen uit de controle verwijderen?',
              )
            )
              clearPending()
          }}
        >
          Controle wissen
        </button>
      </div>
      {!!duplicates.length && (
        <p className="notice warn">
          {duplicates.length} dubbele EAN-code(s). Bij het opslaan worden ze
          samengevoegd tot één aansluiting.
        </p>
      )}
      {report?.warnings.map((w, i) => (
        <p key={i} className="notice warn">
          {w}
        </p>
      ))}
      <div className="grid gap-5 lg:grid-cols-[270px_minmax(0,1fr)] items-start">
        <aside className="panel lg:sticky lg:top-4 !p-4">
          <label className="row text-sm mb-3">
            <input
              type="checkbox"
              checked={filter}
              disabled={!filter && !incomplete.length}
              onChange={(e) => {
                setFilter(e.target.checked)
                setSelected('')
              }}
            />
            Alleen incompleet
          </label>
          <select
            aria-label="Kies aansluiting"
            className="field lg:hidden"
            value={current.id}
            onChange={(e) => setSelected(e.target.value)}
          >
            {rows.map((c, i) => (
              <option value={c.id} key={c.id}>
                {i + 1}. {address(c)} · {c.product}
              </option>
            ))}
          </select>
          <div className="hidden lg:block max-h-[60vh] overflow-y-auto">
            {rows.map((c, i) => (
              <button
                key={c.id}
                onClick={() => {
                  setSelected(c.id)
                  window.scrollTo(0, 0)
                }}
                className={
                  'text-left block w-full p-3 rounded-xl text-sm ' +
                  (c.id === current.id
                    ? 'bg-teal-50 text-teal-800'
                    : 'hover:bg-slate-50')
                }
              >
                <strong className="truncate block">
                  {i + 1}. {address(c)}
                </strong>
                {c.product} ·{' '}
                {missing(c) ? missing(c) + ' te controleren' : 'Compleet'}
                {duplicates.includes(c) ? ' · Dubbel' : ''}
              </button>
            ))}
          </div>
        </aside>
        <div className="min-w-0">
          <div className="row mb-3 justify-between">
            <strong className="truncate">
              {current.origin || current.sourceFile || 'Aansluiting'}{' '}
              {duplicates.includes(current) && ' · Dubbel'}
            </strong>
            <button
              className="iconbtn danger"
              aria-label="Aansluiting verwijderen"
              onClick={() => {
                if (confirm('Deze aansluiting verwijderen?'))
                  setPendingConnections((prev) =>
                    prev.filter((c) => c.id !== current.id),
                  )
              }}
            >
              <Trash2 size={18} />
            </button>
          </div>
          {message && <p className="notice">{message}</p>}
          {current.evidence && (
            <p className="text-sm mb-3 break-words">
              Gelezen in het document: “{current.evidence}”
            </p>
          )}
          {items.length > 1 && (
            <div className="panel mb-3 !py-3">
              <CompanyFill
                items={items}
                chosen={items}
                busy={saving}
                apply={(_, after) => {
                  const filled = new Map(after.map((c) => [c.id, c]))
                  setPendingConnections((prev) =>
                    prev.map((c) => filled.get(c.id) ?? c),
                  )
                }}
              />
            </div>
          )}
          <ConnectionForm
            key={current.id}
            value={current}
            errors={validateConnection(current)}
            showErrors
            onChange={(field, value) =>
              setPendingConnections((prev) =>
                prev.map((c) =>
                  c.id === current.id ? applyFieldChange(c, field, value) : c,
                ),
              )
            }
          />
          <div className="panel stickybar row justify-between mt-4">
            {error && <p role="alert">{error}</p>}
            <div className="flex items-center text-sm">
              <button
                className="iconbtn"
                aria-label="Vorige"
                disabled={index <= 0}
                onClick={() => {
                  setSelected(rows[index - 1].id)
                  window.scrollTo(0, 0)
                }}
              >
                <ChevronLeft />
              </button>
              {index + 1}/{rows.length}
              <button
                className="iconbtn"
                aria-label="Volgende"
                disabled={index >= rows.length - 1}
                onClick={() => {
                  setSelected(rows[index + 1].id)
                  window.scrollTo(0, 0)
                }}
              >
                <ChevronRight />
              </button>
            </div>
            <button className="btn-primary" disabled={saving} onClick={save}>
              <Check size={16} />
              Alles opslaan
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import { ConnectionForm } from '../components/ConnectionForm'
import { useReview } from '../contexts/reviewContext'
import { useConnections } from '../hooks/useConnections'
import { buildKvkPatch } from '../services/kvkMapping'
import { getKvkProfile } from '../services/kvkService'
import { getAllConnections, saveConnections } from '../services/storageService'
import { validateConnection, isValidKvk } from '../utils/validation'
import { address, missing, splitDuplicates } from '../utils/dossier'
import type { ConnectionDraft as Draft } from '../models/connection'

function useAutofill() {
  const { connections, setPendingConnections } = useReview()
  const [initial] = useState(connections)
  const [messages, setMessages] = useState<Record<string, string>>({})
  useEffect(() => {
    const controller = new AbortController()
    const queue = Array.from(
      new Set(
        initial
          .filter((c) => isValidKvk(c.kvkNumber) && !c.kvkChecked)
          .map((c) => c.kvkNumber!.replace(/\s/g, '')),
      ),
    )
    const originals = new Map(initial.map((c) => [c.id, c]))
    async function worker() {
      while (queue.length && !controller.signal.aborted) {
        const number = queue.shift()!
        try {
          const profile = await getKvkProfile(number, controller.signal)
          if (controller.signal.aborted) return
          if (profile.kvkNumber !== number) throw Error()
          const changes = buildKvkPatch(
            profile,
            profile.signatories.length === 1
              ? profile.signatories[0]
              : undefined,
          )
          setPendingConnections((prev) =>
            prev.map((c) => {
              const before = originals.get(c.id)
              if (
                !before ||
                before.kvkNumber?.replace(/\s/g, '') !== number ||
                c.kvkNumber !== before.kvkNumber ||
                c.kvkChecked
              )
                return c
              const patch = { ...changes }
              const invoiceEdited = Object.keys(patch).some(
                (k) =>
                  k.startsWith('invoice') &&
                  c[k as keyof Draft] !== before[k as keyof Draft],
              )
              for (const field of Object.keys(patch) as (keyof Draft)[]) {
                if (
                  before[field] !== c[field] ||
                  (invoiceEdited && field.startsWith('invoice')) ||
                  (field.startsWith('authorized') && c.authorizedSignatory)
                )
                  delete patch[field]
              }
              return { ...c, ...patch, kvkChecked: true }
            }),
          )
          setMessages((prev) => ({
            ...prev,
            [number]:
              'KVK gevonden in de testomgeving. Controleer de aangevulde gegevens.',
          }))
        } catch {
          if (!controller.signal.aborted)
            setMessages((prev) => ({
              ...prev,
              [number]:
                'KVK niet kunnen ophalen. Vul de gegevens handmatig in.',
            }))
        }
      }
    }
    const timer = window.setTimeout(
      () => void Promise.all([worker(), worker()]),
      50,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [initial, setPendingConnections])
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
      const { duplicates, unique } = splitDuplicates(
        items,
        await getAllConnections(),
      )
      const skip =
        duplicates.length &&
        confirm(
          duplicates.length +
            ' dubbele EAN-code(s) gevonden. Kies OK om ze over te slaan of Annuleren om terug te gaan.',
        )
      if (duplicates.length && !skip) return
      const count = unique.filter(missing).length
      if (count && !confirm(count + ' incompleet. Toch opslaan?')) return
      if (unique.length) await saveConnections(unique)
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
  const message = messages[current.kvkNumber?.replace(/\s/g, '') || '']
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
          {duplicates.length} dubbele EAN-code(s). Controleer ze voor het
          opslaan.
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
              {current.sourceFile || 'Aansluiting'}{' '}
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
          <ConnectionForm
            key={current.id}
            value={current}
            errors={validateConnection(current)}
            showErrors
            onChange={(field, value) =>
              setPendingConnections((prev) =>
                prev.map((c) =>
                  c.id === current.id ? { ...c, [field]: value } : c,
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

import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Trash2 } from 'lucide-react'
import { ConnectionForm } from '../components/ConnectionForm'
import {
  createDraftConnection,
  type ConnectionDraft as Draft,
} from '../models/connection'
import {
  getConnectionById,
  saveConnection,
  deleteConnection,
  getAllConnections,
  demoMode,
} from '../services/storageService'
import { validateConnection } from '../utils/validation'
import { splitDuplicates } from '../utils/dossier'

const draftKey = demoMode ? 'demo.manual' : 'impact.manual'
function resume() {
  try {
    return JSON.parse(
      sessionStorage.getItem(draftKey) || 'null',
    ) as Draft | null
  } catch {
    return null
  }
}
export function ConnectionDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const back = useLocation().state?.fromEnergy ? '/beheer' : '/connections'
  const fresh = !id || ['new', 'nieuw'].includes(id)
  const [item, setItem] = useState<Draft | null>()
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const [show, setShow] = useState(false)
  useEffect(() => {
    let alive = true
    if (fresh) {
      setItem(resume() ?? createDraftConnection())
    } else
      getConnectionById(id).then((c) => {
        if (alive) setItem(c ?? null)
      })
    return () => {
      alive = false
    }
  }, [id, fresh])
  if (!item)
    return (
      <div className="panel">
        <p>
          {item === undefined ? 'Laden…' : 'Deze aansluiting is niet gevonden.'}
        </p>
        <Link className="textlink" to="/connections">
          Naar overzicht
        </Link>
      </div>
    )
  const errors = validateConnection(item)
  const count = Object.keys(errors).length
  async function save() {
    if (!item || saving) return
    setShow(true)
    if (
      count &&
      !confirm(
        'Er zijn nog ' +
          count +
          ' velden om te controleren. Toch als incompleet opslaan?',
      )
    )
      return
    setSaving(true)
    try {
      const existing = (await getAllConnections()).filter(
        (c) => c.id !== item.id,
      )
      if (
        splitDuplicates([item], existing).duplicates.length &&
        !confirm(
          'Deze EAN bestaat al. Toch een kopie opslaan? Bij export gaat één versie mee.',
        )
      )
        return
      await saveConnection(item)
      if (fresh) sessionStorage.removeItem(draftKey)
      navigate(back)
    } catch {
      setNotice('Opslaan mislukt. Controleer de beschikbare opslagruimte.')
    } finally {
      setSaving(false)
    }
  }
  async function remove() {
    if (
      !item ||
      !confirm(fresh ? 'Dit concept wissen?' : 'Deze aansluiting verwijderen?')
    )
      return
    if (fresh) {
      sessionStorage.removeItem(draftKey)
      setDirty(false)
      setItem(createDraftConnection())
      setShow(false)
      setNotice('')
    } else {
      try {
        await deleteConnection(item.id)
        navigate(back)
      } catch {
        setNotice('Verwijderen mislukt.')
      }
    }
  }
  return (
    <div className="max-w-4xl mx-auto">
      <Link to={back} className="textlink mb-3">
        <ArrowLeft size={17} />
        {back === '/beheer' ? 'Energiebeheer' : 'Overzicht'}
      </Link>
      <div className="toolbar">
        <div>
          <h1>{fresh ? 'Nieuwe aansluiting' : 'Aansluiting bewerken'}</h1>
          <p className="break-all">
            {fresh
              ? 'Je concept blijft bewaard in dit tabblad.'
              : item.sourceFile ||
                'Controleer de gegevens en sla je wijzigingen op.'}
          </p>
        </div>
        <button className="quiet danger" disabled={saving} onClick={remove}>
          <Trash2 size={16} />
          {fresh ? 'Concept wissen' : 'Verwijderen'}
        </button>
      </div>
      <ConnectionForm
        key={item.id}
        value={item}
        errors={errors}
        showErrors={show || !fresh}
        onChange={(field, v) => {
          setDirty(true)
          setItem((prev) =>
            prev
              ? {
                  ...prev,
                  [field]:
                    typeof v === 'string' && field.endsWith('Postcode')
                      ? v.toUpperCase()
                      : v,
                }
              : prev,
          )
        }}
      />
      {fresh && dirty && <DraftSaver item={item} />}
      <div className="stickybar panel row mt-5 justify-between">
        {notice ? (
          <p role="alert">{notice}</p>
        ) : count ? (
          <button
            className="textlink"
            onClick={() => {
              setShow(true)
              document.getElementById(Object.keys(errors)[0])?.focus()
            }}
          >
            {count} te controleren
          </button>
        ) : (
          <span className="pill good">Compleet</span>
        )}
        <button className="btn-primary" disabled={saving} onClick={save}>
          <Check size={17} />
          {saving ? 'Opslaan…' : 'Opslaan'}
        </button>
      </div>
    </div>
  )
}
function DraftSaver({ item }: { item: Draft }) {
  useEffect(() => {
    sessionStorage.setItem(draftKey, JSON.stringify(item))
  }, [item])
  return null
}

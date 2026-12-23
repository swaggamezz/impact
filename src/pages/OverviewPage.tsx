import { CompanyFill } from '../components/CompanyFill'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  CopyPlus,
  FileDown,
  Flame,
  Droplets,
  Waves,
  Zap,
  Plug,
  Pencil,
  Trash2,
  Plus,
  Search,
  Layers3,
  Undo2,
  Upload,
} from 'lucide-react'
import { useConnections } from '../hooks/useConnections'
import { saveConnections } from '../services/storageService'
import type { ConnectionDraft as Draft } from '../models/connection'
import {
  address,
  copyLocation,
  eanKey,
  missing,
  splitDuplicates,
} from '../utils/dossier'

const icons = {
  Elektra: Zap,
  Gas: Flame,
  Water: Droplets,
  Warmte: Waves,
  Onbekend: Plug,
}
export function OverviewPage() {
  const { connections, loading, remove, refresh } = useConnections()
  const [filter, setFilter] = useState('Alle')
  const [q, setQ] = useState('')
  const [selected, select] = useState<string[]>([])
  const [supplier, setSupplier] = useState('')
  const [copy, setCopy] = useState('')
  const [amount, setAmount] = useState(1)
  const [undo, setUndo] = useState<Draft[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [sort, setSort] = useState('recent')
  const total = connections.length
  const incomplete = connections.filter(missing).length
  const doubles = new Set(splitDuplicates(connections).duplicates.map(eanKey))
  const rows = connections
    .filter(
      (c) =>
        (filter === 'Alle' ||
          (filter === 'Incompleet' && missing(c)) ||
          (filter === 'Compleet' && !missing(c)) ||
          (filter === 'Dubbel' && doubles.has(eanKey(c)))) &&
        [
          address(c),
          c.deliveryCity,
          c.deliveryPostcode,
          c.tenaamstelling,
          c.kvkNumber,
          c.eanCode,
          c.product,
          c.supplier,
          c.gridOperator,
          c.sourceFile,
        ]
          .join(' ')
          .replace(/\s/g, '')
          .toLowerCase()
          .includes(q.replace(/\s/g, '').toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'recent'
        ? b.createdAt.localeCompare(a.createdAt)
        : address(a).localeCompare(address(b), 'nl', { numeric: true }),
    )
  const chosen = rows.filter((c) => selected.includes(c.id))
  async function update(
    action: () => Promise<void>,
    message: string,
    old: Draft[] = [],
  ) {
    setBusy(true)
    try {
      await action()
      await refresh()
      setUndo(old)
      setNotice(message)
      select([])
      setCopy('')
      setSupplier('')
    } catch {
      setNotice('Opslaan mislukt. Controleer of je browser opslag toestaat.')
    } finally {
      setBusy(false)
    }
  }
  const bulk = (patch: Partial<Draft>) => {
    if (
      !chosen.length ||
      !confirm(
        'Deze wijziging toepassen op ' +
          chosen.length +
          ' geselecteerde aansluitingen?',
      )
    )
      return
    void update(
      () => saveConnections(chosen.map((c) => ({ ...c, ...patch }))),
      'Selectie bijgewerkt.',
      chosen,
    )
  }
  return (
    <>
      <div className="toolbar">
        <div>
          <h1>Aansluitingen</h1>
          <p>
            {total} opgeslagen · {incomplete} incompleet
          </p>
        </div>
        <div className="row">
          <Link className="btn-secondary" to="/upload">
            <Upload size={17} />
            Upload
          </Link>
          <Link className="btn-primary" to="/connections/new">
            <Plus size={18} />
            Toevoegen
          </Link>
        </div>
      </div>
      {notice && (
        <div role="status" className="notice row justify-between">
          {notice}
          {!!undo.length && (
            <button
              disabled={busy}
              className="textlink"
              onClick={() =>
                update(() => saveConnections(undo), 'Wijziging teruggedraaid.')
              }
            >
              <Undo2 size={16} />
              Ongedaan maken
            </button>
          )}
        </div>
      )}
      {loading ? (
        <p>Gegevens laden…</p>
      ) : !total ? (
        <div className="panel empty">
          <span className="tile mint">
            <Layers3 />
          </span>
          <h2>Voeg je eerste aansluiting toe</h2>
          <p>Begin met een energiefactuur of vul de gegevens zelf in.</p>
          <div className="row justify-center">
            <Link className="btn-primary" to="/upload">
              Upload documenten
            </Link>
            <Link className="btn-secondary" to="/connections/new">
              Handmatig toevoegen
            </Link>
          </div>
        </div>
      ) : (
        <section className="panel records">
          <div className="row">
            <label className="relative flex-1 min-w-[180px]">
              <Search
                size={18}
                className="absolute left-3 top-4 text-slate-400"
              />
              <input
                type="search"
                className="field !pl-10"
                placeholder="Zoek adres, bedrijf of EAN"
                aria-label="Zoek aansluitingen"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  select([])
                }}
              />
            </label>
            <select
              aria-label="Sorteer"
              className="field !w-auto"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="recent">Nieuwste eerst</option>
              <option value="location">Op adres</option>
            </select>
          </div>
          <div className="row justify-between my-4">
            <div className="row !gap-1">
              {[
                'Alle',
                'Incompleet',
                'Compleet',
                ...(doubles.size ? ['Dubbel'] : []),
              ].map((name) => (
                <button
                  key={name}
                  aria-pressed={filter === name}
                  className="filter"
                  onClick={() => {
                    setFilter(name)
                    select([])
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            {!!rows.length && (
              <label className="row text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={chosen.length === rows.length}
                  onChange={(e) =>
                    select(e.target.checked ? rows.map((c) => c.id) : [])
                  }
                />
                Alles selecteren ({rows.length})
              </label>
            )}
          </div>
          {!!chosen.length && (
            <div className="notice row">
              <strong>{chosen.length} geselecteerd</strong>
              <Link
                className="btn-primary"
                to="/export"
                state={{ ids: chosen.map((c) => c.id) }}
              >
                <FileDown size={17} />
                Selectie exporteren
              </Link>
              <button
                className="btn-secondary"
                disabled={busy}
                onClick={() => bulk({ invoiceSameAsDelivery: true })}
              >
                Factuuradres gelijk aan levering
              </button>
              <input
                className="field !w-auto max-w-full"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Leverancier"
                aria-label="Leverancier voor selectie"
              />
              <button
                disabled={!supplier.trim() || busy}
                className="btn-primary"
                onClick={() => bulk({ supplier: supplier.trim() })}
              >
                Leverancier instellen
              </button>
              <CompanyFill
                items={connections}
                chosen={chosen}
                busy={busy}
                apply={(before, after) =>
                  void update(
                    () => saveConnections(after),
                    'Bedrijfsgegevens aangevuld.',
                    before,
                  )
                }
              />
            </div>
          )}
          {!rows.length && (
            <p className="text-center py-10">
              Geen aansluitingen gevonden. Pas je zoekopdracht of filter aan.
            </p>
          )}
          {rows.map((c) => {
            const Icon = icons[c.product || 'Onbekend'] || Plug
            const n = missing(c)
            const path = '/connections/' + c.id
            return (
              <article className="border-t py-4" key={c.id}>
                <div className="record">
                  <input
                    type="checkbox"
                    aria-label={'Selecteer ' + address(c)}
                    checked={selected.includes(c.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selected, c.id]
                          : selected.filter((id) => id !== c.id),
                      )
                    }
                  />
                  <span
                    className={
                      'tile ' +
                      (c.product === 'Gas'
                        ? 'purple'
                        : c.product === 'Elektra'
                          ? 'mint'
                          : 'blue')
                    }
                  >
                    <Icon size={21} />
                  </span>
                  <Link to={path} className="min-w-0 hover:underline">
                    <strong className="block truncate">
                      {address(c)}
                      {c.deliveryCity ? ', ' + c.deliveryCity : ''}
                    </strong>
                    <p className="truncate text-sm">
                      {c.tenaamstelling || 'Tenaamstelling ontbreekt'}
                    </p>
                  </Link>
                  <div className="text-sm">
                    <strong>{c.product || 'Geen product'}</strong>
                    <p>{c.eanCode || 'Geen EAN'}</p>
                  </div>
                  <div>
                    <span className={'pill ' + (n ? 'warn' : 'good')}>
                      {n ? (
                        'Incompleet (' + n + ')'
                      ) : (
                        <>
                          <Check size={14} />
                          Compleet
                        </>
                      )}
                    </span>
                    {doubles.has(eanKey(c)) && (
                      <span className="pill warn">Dubbel</span>
                    )}
                  </div>
                  <div className="flex">
                    <Link
                      className="iconbtn"
                      title="Bewerken"
                      aria-label="Bewerken"
                      to={path}
                    >
                      <Pencil size={17} />
                    </Link>
                    <button
                      className="iconbtn"
                      aria-label="Zelfde adres gebruiken"
                      title="Zelfde adres gebruiken"
                      onClick={() => {
                        setCopy(copy === c.id ? '' : c.id)
                        setAmount(1)
                      }}
                    >
                      <CopyPlus size={18} />
                    </button>
                    <button
                      className="iconbtn danger"
                      aria-label="Verwijderen"
                      title="Verwijderen"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(address(c) + ' verwijderen?'))
                          void update(
                            () => remove(c.id),
                            'Aansluiting verwijderd.',
                            [c],
                          )
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>
                {copy === c.id && (
                  <div className="notice mt-4 row">
                    <label>
                      Extra aansluitingen op dit adres
                      <select
                        value={amount}
                        className="field !w-auto ml-2"
                        onChange={(e) => setAmount(+e.target.value)}
                      >
                        {Array.from({ length: 20 }, (_, i) => (
                          <option key={i}>{i + 1}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      disabled={busy}
                      className="btn-primary"
                      onClick={() =>
                        update(
                          () =>
                            saveConnections(
                              Array.from({ length: amount }, () =>
                                copyLocation(c),
                              ),
                            ),
                          'Toegevoegd. Vul per aansluiting de energiegegevens in.',
                        )
                      }
                    >
                      Toevoegen
                    </button>
                    <p>
                      Alleen bedrijfsgegevens en adressen worden overgenomen.
                    </p>
                  </div>
                )}
              </article>
            )
          })}
          <div className="row justify-between border-t pt-5">
            <p className="text-sm">
              {total - incomplete} van {total} compleet
            </p>
            <Link className="btn-primary" to="/export">
              Naar export <FileDown size={18} />
            </Link>
          </div>
        </section>
      )}
    </>
  )
}

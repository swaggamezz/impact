import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  CalendarPlus,
  ChartNoAxesColumn,
  ChevronRight,
  Download,
  Droplets,
  Flame,
  Plug,
  Waves,
  Zap,
} from 'lucide-react'
import { useConnections } from '../hooks/useConnections'
import { address, missing, splitDuplicates } from '../utils/dossier'
import {
  agendaFile,
  annual,
  byLocation,
  day,
  daysTo,
  nl,
  unitFor,
} from '../utils/energy'
import {
  CONNECTION_PRODUCTS,
  type ConnectionProduct,
  type ConnectionDraft as Draft,
} from '../models/connection'
import './energy.css'

const palette = {
  Elektra: ['#b9ee71', Zap],
  Gas: ['#60d6da', Flame],
  Water: ['#9abaff', Droplets],
  Warmte: ['#ffbd82', Waves],
  Onbekend: ['#ccd5de', Plug],
} as const
const formatDate = (s: string) =>
  new Date(s + 'T12:00:00').toLocaleDateString('nl-NL', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
const productOf = (c: Draft): ConnectionProduct =>
  c.product && CONNECTION_PRODUCTS.includes(c.product) ? c.product : 'Onbekend'
const edit = (c: Draft) => '/connections/' + c.id
function calendar(items: Draft[]) {
  const link = document.createElement('a')
  link.download = 'impact-contractagenda.ics'
  link.href = URL.createObjectURL(
    new Blob([agendaFile(items)], { type: 'text/calendar;charset=utf-8' }),
  )
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
export default function EnergyPage() {
  const { connections, loading } = useConnections()
  const [company, setCompany] = useState('')
  const [selected, choose] = useState<ConnectionProduct>()
  const [windowDays, setWindowDays] = useState(90)
  const [more, setMore] = useState(false)
  const [expanded, expand] = useState(false)
  const today = day()
  const name = (c: Draft) => c.tenaamstelling?.trim() || 'Geen tenaamstelling'
  const names = [...new Set(connections.map(name))].sort((a, b) =>
    a.localeCompare(b, 'nl'),
  )
  const { unique: rows, duplicates } = splitDuplicates(
    connections
      .filter((c) => !company || name(c) === company)
      .sort(
        (a, b) =>
          missing(a) - missing(b) || b.createdAt.localeCompare(a.createdAt),
      ),
  )
  const groups = byLocation(rows)
  const products = CONNECTION_PRODUCTS.map((key) => ({
    key,
    items: rows.filter((c) => productOf(c) === key),
  })).filter((p) => p.items.length)
  const product = products.find((p) => p.key === selected) ?? products[0]
  const known = (product?.items ?? []).filter(
    (c) => unitFor(c) && annual(c) !== null,
  )
  const ranked = byLocation(known)
    .map((group) => ({
      item: group[0],
      value: group.reduce((sum, c) => sum + annual(c)!, 0),
      group,
    }))
    .sort((a, b) => b.value - a.value)
  const total = ranked.reduce((sum, item) => sum + item.value, 0)
  const dates = rows.map((c) => ({ c, days: daysTo(c.contractEnd, today) }))
  const upcoming = dates
    .filter((x) => x.days !== null && x.days >= 0)
    .sort((a, b) => a.days! - b.days!)
  const deadlines = dates
    .filter((x) =>
      windowDays === -1
        ? x.days === null
        : windowDays === 0
          ? x.days !== null && x.days < 0
          : x.days !== null && x.days >= 0 && x.days <= windowDays,
    )
    .sort((a, b) => (windowDays === 0 ? b.days! - a.days! : a.days! - b.days!))
  const endSoon = upcoming.filter((x) => x.days! <= 90).length
  const ratios = products.map(({ items }) => (items.length / rows.length) * 100)
  if (loading) return <p>Je portefeuille wordt geladen…</p>
  return (
    <div className="energy">
      <div className="toolbar">
        <div>
          <h1>Energiebeheer</h1>
          <p>Bekijk je panden, jaarverbruik en contracten.</p>
        </div>
        {!!rows.length && (
          <div className="row min-w-0">
            {names.length > 1 && (
              <select
                aria-label="Bedrijf"
                className="field !w-auto max-w-full"
                value={company}
                onChange={(e) => {
                  setCompany(e.target.value)
                  choose(undefined)
                  setMore(false)
                  expand(false)
                }}
              >
                <option value="">Alle bedrijven</option>
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            )}
            <Link
              className="btn-secondary"
              to="/export"
              state={{ ids: rows.map((c) => c.id) }}
            >
              <Download size={17} />
              Exporteren
            </Link>
          </div>
        )}
      </div>
      {!rows.length ? (
        <div className="panel empty">
          <span className="tile mint">
            <Building2 />
          </span>
          <h2>Voeg je eerste pand toe</h2>
          <p>
            Na het opslaan zie je hier je aansluitingen per pand en wanneer je
            contracten aflopen.
          </p>
          <div className="row justify-center">
            <Link className="btn-primary" to="/upload">
              Documenten uploaden
            </Link>
            <Link className="btn-secondary" to="/connections/new">
              Handmatig toevoegen
            </Link>
          </div>
        </div>
      ) : (
        <>
          <section className="portfolio">
            <div className="mix">
              <div className="portfolio-mix-chart">
                <svg viewBox="0 0 120 120" aria-hidden="true">
                  {products.map(({ key }, i) => (
                    <circle
                      key={key}
                      cx="60"
                      cy="60"
                      r="52"
                      pathLength="100"
                      fill="none"
                      stroke={palette[key][0]}
                      strokeWidth="12"
                      strokeDasharray={
                        Math.max(
                          ratios[i] -
                            (products.length > 1
                              ? Math.min(ratios[i] / 4, 1.3)
                              : 0),
                          0,
                        ) + ' 100'
                      }
                      strokeDashoffset={
                        -ratios.slice(0, i).reduce((a, b) => a + b, 0)
                      }
                    />
                  ))}
                </svg>
                <div>
                  <b>{rows.length}</b>
                  <span>
                    {rows.length === 1 ? 'aansluiting' : 'aansluitingen'}
                  </span>
                </div>
              </div>
              <div className="mixcopy">
                <h2>Portefeuille</h2>
                {products.map(({ key, items }) => (
                  <div key={key}>
                    <i style={{ background: palette[key][0] }} />
                    {key}
                    <strong>{items.length}</strong>
                  </div>
                ))}
              </div>
            </div>
            <div className="metrics">
              <a href="#panden">
                <Building2 />
                <b>{groups.length}</b>{' '}
                {groups.length === 1 ? 'Locatie' : 'Locaties'}
                <ArrowUpRight />
              </a>
              <a
                href="#contracten"
                onClick={() => {
                  setWindowDays(90)
                  setMore(false)
                }}
              >
                <CalendarClock />
                <b>{endSoon}</b>Afloop binnen 90 dagen
                <ArrowUpRight />
              </a>
            </div>
          </section>
          {!!duplicates.length && (
            <p className="notice warn mt-3">
              {duplicates.length} dubbele EAN-code(s) tellen één keer mee.
            </p>
          )}
          <div className="energy-grid">
            <section className="panel">
              <h2>
                <ChartNoAxesColumn /> Jaarverbruik
              </h2>
              <div className="row my-4">
                {products.map(({ key }) => (
                  <button
                    key={key}
                    className="filter"
                    aria-pressed={key === product.key}
                    onClick={() => {
                      choose(key)
                      expand(false)
                    }}
                  >
                    {key}
                  </button>
                ))}
              </div>
              {known.length ? (
                <>
                  <strong className="total">
                    {nl(total)} <small>{unitFor(known[0])}</small>
                  </strong>
                  <p className="text-sm">
                    Opgegeven voor {known.length} van {product.items.length}{' '}
                    aansluitingen
                  </p>
                  <div className="bars">
                    {ranked
                      .slice(0, expanded ? undefined : 5)
                      .map(({ item, value, group }) => (
                        <a href={'#pand-' + item.id} key={item.id}>
                          <span>
                            {address(item)}
                            {group.length > 1 ? ' (' + group.length + ')' : ''}
                          </span>
                          <strong>{nl(value)}</strong>
                          <div>
                            <div
                              style={{
                                width:
                                  (100 * value) / (ranked[0].value || 1) + '%',
                              }}
                            />
                          </div>
                        </a>
                      ))}
                  </div>
                  {ranked.length > 5 && (
                    <button
                      className="textlink"
                      onClick={() => expand(!expanded)}
                    >
                      {expanded ? 'Minder tonen' : 'Alle locaties tonen'}
                    </button>
                  )}
                </>
              ) : (
                <p>
                  Vul het jaarverbruik in bij een aansluiting om locaties te
                  vergelijken.
                </p>
              )}
              {known.length < product.items.length && (
                <Link
                  className="textlink mt-4"
                  state={{ fromEnergy: true }}
                  to={edit(product.items.find((c) => !known.includes(c))!)}
                >
                  Ontbrekende gegevens invullen <ChevronRight size={16} />
                </Link>
              )}
            </section>
            <section className="panel" id="contracten">
              <h2>
                <CalendarClock /> Contractagenda
              </h2>
              <div className="row my-4">
                {[
                  [90, '90 dagen'],
                  [Infinity, 'Alle komende'],
                  [0, 'Verlopen'],
                  [-1, 'Geen datum'],
                ].map(([n, label]) => (
                  <button
                    key={label}
                    className="filter"
                    aria-pressed={windowDays === n}
                    onClick={() => {
                      setWindowDays(Number(n))
                      setMore(false)
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {!deadlines.length && <p>Geen aansluitingen in deze periode.</p>}
              {deadlines.slice(0, more ? undefined : 4).map(({ c, days }) => (
                <Link
                  className="deadline"
                  state={{ fromEnergy: true }}
                  to={edit(c)}
                  key={c.id}
                >
                  <div>
                    <strong>{address(c)}</strong>
                    <p>
                      {productOf(c)} · {c.supplier || 'Geen leverancier'}
                    </p>
                  </div>
                  <div>
                    {days === null ? (
                      'Datum invullen'
                    ) : (
                      <>
                        <strong>{formatDate(c.contractEnd!)}</strong>
                        <p className={days <= 30 ? '!text-amber-800' : ''}>
                          {days < 0
                            ? 'Verlopen'
                            : days === 0
                              ? 'Vandaag'
                              : days === 1
                                ? 'Morgen'
                                : 'Over ' + days + ' dagen'}
                        </p>
                      </>
                    )}
                  </div>
                  <ChevronRight size={16} />
                </Link>
              ))}
              {deadlines.length > 4 && (
                <button
                  className="textlink my-2"
                  onClick={() => setMore(!more)}
                >
                  {more
                    ? 'Minder tonen'
                    : 'Alles tonen (' + deadlines.length + ')'}
                </button>
              )}
              {windowDays > 0 && !!deadlines.length && (
                <div className="agenda">
                  <button
                    className="textlink"
                    onClick={() => calendar(deadlines.map((x) => x.c))}
                  >
                    <CalendarPlus size={18} /> Agenda downloaden (.ics)
                  </button>
                  <p>
                    Importeer de controlemomenten in je agenda. Ze vallen 30 dagen voor de einddatum of vandaag als er minder dan 30 dagen over zijn.
                  </p>
                </div>
              )}
            </section>
          </div>
          <section className="panel" id="panden">
            <h2>
              <Building2 /> Locaties
            </h2>
            <p className="mt-1 mb-4 text-sm">
              Bekijk per adres de aansluitingen en pas ze direct aan.
              Onvolledige adressen staan apart.
            </p>
            {groups.map((group) => (
              <div className="site" key={group[0].id}>
                <div>
                  <strong>{address(group[0])}</strong>
                  <p>
                    {group[0].deliveryPostcode} {group[0].deliveryCity}
                  </p>
                </div>
                <div>
                  {group.map((c) => {
                    const Icon = palette[productOf(c)][1]
                    return (
                      <Link
                        key={c.id}
                        id={'pand-' + c.id}
                        state={{ fromEnergy: true }}
                        to={edit(c)}
                      >
                        <Icon size={18} />
                        <span>
                          <b>{productOf(c)}</b>
                          <small>{c.eanCode || 'EAN ontbreekt'}</small>
                        </span>
                        <span>
                          {annual(c) !== null && unitFor(c)
                            ? nl(annual(c)!) + ' ' + unitFor(c)
                            : 'Verbruik invullen'}
                        </span>
                        <ChevronRight size={16} />
                      </Link>
                    )
                  })}
                </div>
                <Link
                  className="textlink"
                  to="/export"
                  state={{ ids: group.map((c) => c.id) }}
                >
                  <Download size={16} />
                  Export
                </Link>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  )
}

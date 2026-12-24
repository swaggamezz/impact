import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  House,
  ChartNoAxesCombined,
  Layers3,
  CircleHelp,
  X,
  FileDown,
  CloudUpload,
  ArrowRight,
  ShieldCheck,
  LockKeyhole,
} from 'lucide-react'
import { useReview } from '../contexts/reviewContext'
import { demoMode } from '../services/storageService'
import { exitDemo } from '../utils/dossier'
import { getCloudState, startCloudSync, subscribeCloud } from '../services/cloudSync'
import { currentSession, setAccessCode } from '../services/apiClient'

const lock = () => {
  setAccessCode('')
  location.reload()
}
const nav = [
  ['/', 'Start', House],
  ['/upload', 'Upload', CloudUpload],
  ['/connections', 'Aansluitingen', Layers3],
  ['/beheer', 'Beheer', ChartNoAxesCombined],
  ['/export', 'Export', FileDown],
] as const
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const help = useRef<HTMLDialogElement>(null)
  const cloud = useSyncExternalStore(subscribeCloud, getCloudState)
  useEffect(() => startCloudSync(), [])
  const { connections } = useReview()
  const active = ['/', '/beheer'].includes(pathname)
    ? pathname
    : pathname === '/export'
      ? '/export'
      : ['/upload', '/ocr-preview'].includes(pathname)
        ? '/upload'
        : '/connections'
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <>
      <header className="top">
        <div className="wrap flex items-center justify-between">
          <Link to="/" aria-label="Impact Energy start">
            <img
              className="brand"
              src="/impactenergy-logo-header-full.png"
              alt="Impact Energy"
            />
          </Link>
          <nav>
            {nav.map(([to, title, Icon]) => (
              <Link
                aria-current={active === to ? 'page' : undefined}
                key={to}
                to={to}
              >
                <Icon size={18} />
                {title}
              </Link>
            ))}
          </nav>
          <button className="help" onClick={() => help.current?.showModal()}>
            <CircleHelp size={19} />
            Hulp
          </button>
        </div>
      </header>
      <dialog
        ref={help}
        className="panel max-w-md w-[92%] m-auto backdrop:bg-slate-950/40"
      >
        <div className="flex items-center justify-between">
          <h2>Hulp bij je dossier</h2>
          <button
            className="iconbtn"
            aria-label="Sluiten"
            onClick={() => help.current?.close()}
          >
            <X />
          </button>
        </div>
        {[
          [
            'Wat heb ik nodig?',
            'Pak een energiefactuur of contract per locatie. Een EAN is een code van 18 cijfers per aansluiting. Eén pand kan meerdere codes hebben.',
          ],
          [
            'Wat gebeurt er met mijn gegevens?',
            'Je dossier staat in deze browser. Anderen met hetzelfde browserprofiel kunnen het zien. Zet je de online opslag aan, dan staat er ook een versleutelde kopie online die alleen met het wachtwoord te lezen is. Documenten gaan bij AI-analyse naar de ingestelde AI-dienst. Voor adrescontrole en bedrijfsgegevens gebruiken we PDOK en ' +
              (currentSession()?.kvkTestMode ? 'de KVK-testomgeving.' : 'de KVK.'),
          ],
          [
            'Hoe lever ik mijn dossier aan?',
            'Controleer je aansluitingen en kies Export. Download het bestand en stuur het zelf naar je contactpersoon bij Impact Energy.',
          ],
          [
            'Hoe installeer ik de app?',
            'Open het deelmenu in Safari of het menu in Chrome en kies Zet op beginscherm of App installeren.',
          ],
        ].map(([q, a]) => (
          <details key={q} className="border-t py-4 mt-2">
            <summary className="cursor-pointer font-semibold">{q}</summary>
            <p className="mt-2">{a}</p>
          </details>
        ))}
      </dialog>
      <main className="wrap">
        {demoMode && (
          <div className="notice flex flex-wrap items-center justify-between gap-3">
            <strong>Voorbeeldmodus · Fictieve gegevens</strong>
            <button className="btn-secondary" onClick={exitDemo}>
              Voorbeeld afsluiten <X size={16} />
            </button>
          </div>
        )}
        {connections.length > 0 &&
          !['/controle', '/upload'].includes(pathname) && (
            <Link
              to="/controle"
              className="notice flex gap-2 items-center justify-between"
            >
              {connections.length}{' '}
              {connections.length === 1
                ? 'aansluiting wacht'
                : 'aansluitingen wachten'}{' '}
              op controle <ArrowRight />
            </Link>
          )}
        {children}
      </main>
      <footer className="wrap flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <ShieldCheck size={17} />
          {!cloud.linked
            ? 'Dossier lokaal opgeslagen in deze browser'
            : cloud.error
              ? 'Lokaal opgeslagen, nog niet online'
              : cloud.busy || cloud.dirty
                ? 'Online opslaan…'
                : 'Versleuteld online opgeslagen'}
        </span>
        <span className="flex gap-5">
          <button onClick={() => help.current?.showModal()}>
            Hulp en privacy
          </button>
          <button className="flex items-center gap-1" onClick={lock}>
            <LockKeyhole size={14} /> Vergrendelen
          </button>
        </span>
      </footer>
    </>
  )
}

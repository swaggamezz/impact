import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ChevronRight,
  CloudUpload,
  FileDown,
  Files,
  ListChecks,
  PenLine,
  RotateCcw,
  BookOpen,
  ChartNoAxesCombined,
  Check,
} from 'lucide-react'
import { useReview } from '../contexts/reviewContext'
import { useUploads } from '../contexts/uploadContext'
import { useConnections } from '../hooks/useConnections'
import { demoMode } from '../services/storageService'
import { missing, startDemo } from '../utils/dossier'
import { CloudStorage } from '../components/CloudStorage'
import { getCloudState } from '../services/cloudSync'
import { Landscape } from '../components/Landscape'
export function HomePage() {
  const { connections, reset } = useConnections()
  const { connections: pending, clearPending } = useReview()
  const { photoFiles, pdfFiles, excelFiles, clearUploads } = useUploads()
  const resume = sessionStorage.getItem(
    demoMode ? 'demo.manual' : 'impact.manual',
  )
  const total = connections.length
  const count = connections.filter(missing).length
  const files = photoFiles.length + pdfFiles.length + excelFiles.length
  const steps = [
    [
      Files,
      'Gegevens toevoegen',
      files
        ? files + ' bestanden geselecteerd'
        : 'Upload je facturen of vul zelf in.',
      '/upload',
      'blue',
    ],
    [
      ListChecks,
      'Aansluitingen controleren',
      pending.length
        ? pending.length + ' te controleren'
        : count
          ? count + ' incompleet'
          : total
            ? 'Alle gegevens zijn ingevuld.'
            : 'Controleer en vul aan waar nodig.',
      pending.length ? '/controle' : '/connections',
      'mint',
    ],
    [
      FileDown,
      'Dossier exporteren',
      'Download als Excel, CSV of PDF.',
      '/export',
      'purple',
    ],
  ] as const
  const current = pending.length ? 1 : !total ? 0 : count ? 1 : 2
  async function clear() {
    if (
      !confirm(
        getCloudState().linked
          ? 'Alle aansluitingen wissen, ook online en op je andere apparaten? Wil je alleen dit apparaat leegmaken, kies dan eerst Loskoppelen bij Online opslag.'
          : 'Alle opgeslagen aansluitingen, uploads en concepten in deze browser wissen? Dit kun je niet ongedaan maken.',
      )
    )
      return
    try {
      await reset()
      clearUploads()
      clearPending()
      sessionStorage.removeItem(demoMode ? 'demo.manual' : 'impact.manual')
    } catch {
      alert('Wissen is niet gelukt. Controleer je browseropslag.')
    }
  }
  return (
    <>
      <section className="hero">
        <Landscape />
        <div className="relative">
          <div className="kicker">
            <i />
            Aansluitingen aanleveren
          </div>
          <h1>Jouw energiedossier</h1>
          <p>
            Verzamel je aansluitgegevens voor Impact Energy. Upload je
            documenten of voeg zelf een aansluiting toe.
          </p>
          <div className="flex gap-3 flex-wrap">
            <Link className="btn-primary" to="/upload">
              <CloudUpload size={20} />
              Upload documenten
            </Link>
            <Link className="btn-secondary" to="/connections/new">
              <PenLine size={17} />
              {resume ? 'Concept hervatten' : 'Handmatig toevoegen'}
            </Link>
          </div>
        </div>
      </section>
      <div className="section-title">
        <h2>Je dossier in 3 stappen</h2>
        <Link to="/connections" className="textlink">
          {total} {total === 1 ? 'aansluiting' : 'aansluitingen'}{' '}
          <ChevronRight size={17} />
        </Link>
      </div>
      <div className="steps">
        {steps.map(([Icon, title, desc, path, tone], idx) => (
          <Link key={title} className={'step ' + tone} to={path}>
            <span className="tile">
              <Icon size={24} />
            </span>
            <div>
              <small>
                {idx < current ? (
                  <>
                    <Check size={14} />
                    Voltooid
                  </>
                ) : (
                  'Stap ' + (idx + 1)
                )}
              </small>
              <h3>{title}</h3>
              <p>{desc}</p>
            </div>
            <ArrowRight className="go" size={20} />
          </Link>
        ))}
      </div>
      {!!total && (
        <Link className="trial" to="/beheer">
          <ChartNoAxesCombined size={25} />
          <div>
            <strong>Energiebeheer</strong>{' '}
            <span>Vergelijk panden en bekijk welke contracten aflopen.</span>
          </div>
          <b className="textlink">
            Open beheer <ArrowRight size={16} />
          </b>
        </Link>
      )}
      {!demoMode && <CloudStorage />}
      {!demoMode && (
        <div className="trial">
          <BookOpen size={22} />
          <div>
            <strong>Eerst even rondkijken?</strong>{' '}
            <span>Probeer de app met voorbeeldgegevens.</span>
          </div>
          <button onClick={startDemo} className="textlink">
            Open voorbeeld <ArrowRight size={16} />
          </button>
        </div>
      )}
      <div className="flex justify-end">
        <button className="quiet" onClick={clear}>
          <RotateCcw size={14} />
          Gegevens wissen
        </button>
      </div>
    </>
  )
}

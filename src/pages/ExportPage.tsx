import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  FileSpreadsheet,
  FileText,
  Table2,
  Download,
  Share2,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react'
import { useConnections } from '../hooks/useConnections'
import { missing, splitDuplicates } from '../utils/dossier'
import { validateConnectionWarnings } from '../utils/validation'
import { demoMode } from '../services/storageService'
const formats = [
  ['xlsx', 'Excel', 'Voor beheer en nabewerking', FileSpreadsheet, 'mint'],
  ['pdf', 'PDF', 'Leesbaar rapport per aansluiting', FileText, 'purple'],
  ['csv', 'CSV', 'Voor import in andere systemen', Table2, 'blue'],
] as const
export function ExportPage() {
  const { connections, loading } = useConnections()
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { unique, duplicates } = splitDuplicates(
    [...connections].sort(
      (a, b) =>
        missing(a) - missing(b) || b.createdAt.localeCompare(a.createdAt),
    ),
  )
  const incomplete = unique.filter(missing).length
  const warnings = unique.filter(
    (c) => Object.keys(validateConnectionWarnings(c)).length,
  ).length
  const [completeOnly, setCompleteOnly] = useState(false)
  const items = completeOnly ? unique.filter((c) => !missing(c)) : unique
  async function generate(format: (typeof formats)[number][0]) {
    if (!items.length || busy) return
    if (
      incomplete &&
      !completeOnly &&
      !confirm(incomplete + ' incompleet. Toch exporteren?')
    )
      return
    setBusy(true)
    setError('')
    setFile(undefined)
    try {
      const lib = await import('../services/exportService')
      const blob = {
        xlsx: lib.createXlsxBlob,
        pdf: lib.createPdfBlob,
        csv: lib.createCsvBlob,
      }[format](items)
      const name =
        (demoMode ? 'voorbeeld-' : '') +
        'impact-energy-' +
        new Date().toISOString().slice(0, 10) +
        '.' +
        format
      const result = new File([blob], name, { type: blob.type })
      setFile(result)
      lib.downloadBlob(result, name)
    } catch {
      setError('Export mislukt. Probeer een ander formaat.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="max-w-4xl mx-auto">
      <div className="toolbar">
        <div>
          <h1>Dossier exporteren</h1>
          <p>
            Download je bestand en stuur het naar je contactpersoon bij Impact
            Energy.
          </p>
        </div>
      </div>
      {loading ? (
        <p>Laden…</p>
      ) : !connections.length ? (
        <div className="panel empty">
          <h2>Je dossier is nog leeg</h2>
          <p>Sla eerst een aansluiting op.</p>
          <Link className="btn-primary w-fit mx-auto" to="/">
            Terug naar start <ArrowRight size={18} />
          </Link>
        </div>
      ) : (
        <>
          <section className="panel mb-5">
            <div className="toolbar">
              <h2>
                {items.length}{' '}
                {items.length === 1 ? 'aansluiting' : 'aansluitingen'} in je
                export
              </h2>
              <Link to="/connections" className="textlink">
                Overzicht <ArrowRight size={16} />
              </Link>
            </div>
            {!!duplicates.length && (
              <div className="notice warn">
                {duplicates.length} dubbele EAN-code(s) overgeslagen. We kiezen
                de meest volledige aansluiting en bij gelijke volledigheid de
                nieuwste.
              </div>
            )}
            {!!warnings && (
              <p className="mb-3">
                {warnings} met een aandachtspunt, zoals een onbekende meetcode.
              </p>
            )}
            {incomplete ? (
              <label className="row warn rounded-xl px-4 py-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={completeOnly}
                  onChange={(e) => {
                    setCompleteOnly(e.target.checked)
                    setFile(undefined)
                  }}
                />
                {incomplete} incompleet · Alleen complete aansluitingen
                exporteren
              </label>
            ) : (
              <span className="pill good">
                <CheckCircle2 size={16} />
                Alle verplichte velden ingevuld
              </span>
            )}
          </section>
          <div className="steps">
            {formats.map(([ext, title, desc, Icon, tone]) => (
              <button
                disabled={busy || !items.length}
                key={ext}
                className={'step text-left ' + tone}
                onClick={() => generate(ext)}
              >
                <span className="tile">
                  <Icon />
                </span>
                <div>
                  <small>.{ext}</small>
                  <h3>Export {title}</h3>
                  <p>{desc}</p>
                </div>
                <Download className="go" size={18} />
              </button>
            ))}
          </div>
          {busy && (
            <p role="status" className="mt-4">
              Bestand maken…
            </p>
          )}
          {file && (
            <div className="notice row mt-5">
              <strong>Bestand klaar</strong>
              <button
                className="btn-secondary"
                onClick={async () => {
                  ;(await import('../services/exportService')).downloadBlob(
                    file,
                    file.name,
                  )
                }}
              >
                Opnieuw downloaden
              </button>
              {navigator.canShare?.({ files: [file] }) && (
                <button
                  className="btn-primary"
                  onClick={async () => {
                    try {
                      await navigator.share({
                        files: [file],
                        title: 'Impact Energy',
                      })
                    } catch {
                      setError('Delen geannuleerd.')
                    }
                  }}
                >
                  <Share2 size={18} />
                  Delen
                </button>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <p className="mt-6 text-sm">
            Het bestand bevat ook bedrijfs- en bankgegevens. Controleer de
            ontvanger voordat je het deelt.
          </p>
        </>
      )}
    </div>
  )
}

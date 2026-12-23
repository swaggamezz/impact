import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  CloudUpload,
  FileText,
  X,
  ArrowRight,
  Pause,
  Play,
  Square,
  PenLine,
} from 'lucide-react'
import { useReview } from '../contexts/reviewContext'
import { useUploads } from '../contexts/uploadContext'
import { createDraftConnection } from '../models/connection'
import { demoMode } from '../services/storageService'

const id = (f: File) => [f.name, f.lastModified, f.size].join('|')
const ai = import.meta.env.VITE_EXTRACT_PROVIDER !== 'localOCR'
function classify(f: File) {
  if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') return 'pdf'
  if (/\.(png|jpe?g|heic|heif|webp)$/i.test(f.name)) return 'photo'
  if (/\.(xlsx?|csv|docx)$/i.test(f.name)) return 'excel'
}
type Status = { progress: number; message: string; error?: boolean }
async function processFile(
  file: File,
  signal: AbortSignal,
  update: (s: Status) => void,
) {
  const {
    extractConnectionsFromImageWithProvider: image,
    extractConnectionsFromPdfWithProvider: pdf,
    extractConnectionsFromTextWithProvider: text,
  } = await import('../services/extractionProviderService')
  const kind = classify(file)
  const source =
    kind === 'pdf' ? 'OCR_PDF' : kind === 'photo' ? 'OCR_PHOTO' : 'EXCEL'
  const options = { signal, source, allowMultiple: true } as const
  const progress = (p: { progress: number; status: string }) =>
    update({ progress: p.progress, message: p.status })
  async function document() {
    const service = await import('../services/extractorService')
    const word = /\.docx$/i.test(file.name)
    const csv = /\.csv$/i.test(file.name)
    if (!ai && !word) {
      const result = await (
        csv
          ? service.extractConnectionsFromCsvFile
          : service.extractConnectionsFromExcelFile
      )(file)
      return {
        connections: result.connections,
        warning: result.unmappedHeaders.length
          ? 'Controleer de kolommen van dit bestand.'
          : '',
      }
    }
    const input = await (
      word
        ? service.docxFileToText
        : csv
          ? service.csvFileToText
          : service.excelFileToText
    )(file)
    if (
      ('truncated' in input && input.truncated) ||
      ('truncatedRows' in input && input.truncatedRows)
    )
      throw new Error('rows')
    if (!input.text.trim()) throw new Error('empty')
    update({ progress: 0.45, message: ai ? 'AI-analyse' : 'Gegevens uitlezen' })
    return text(input.text, options)
  }
  signal.throwIfAborted()
  const result = await (kind === 'photo'
    ? image(file, options, progress)
    : kind === 'pdf'
      ? pdf(file, options, progress)
      : document())
  if (!result.connections.length) throw new Error('empty')
  const uploadedAt = new Date().toISOString()
  return {
    connections: result.connections.map((c) => {
      const draft = createDraftConnection(source)
      return {
        ...draft,
        ...c,
        id: draft.id,
        createdAt: draft.createdAt,
        source: draft.source,
        sourceFile: file.name,
        uploadedAt,
      }
    }),
    warning: result.warning,
  }
}
const messages: Record<string, string> = {
  'AI-413': 'Te groot. Splits het bestand in kleinere delen.',
  'AI-429': 'De AI is druk. Probeer het over een minuut opnieuw.',
  'AI-500': 'AI is niet beschikbaar. Probeer later opnieuw of vul zelf in.',
  'AI-401': 'AI-toegang ontbreekt. Neem contact op met Impact Energy.',
  'AI-502': 'De AI kon dit niet uitlezen. Probeer een kleiner document.',
  pages: 'Splits de PDF in delen van maximaal 20 pagina’s.',
  rows: 'Te veel gegevens. Splits dit document in kleinere bestanden van maximaal 200 rijen.',
  empty: 'Geen aansluitingen gevonden. Controleer het bestand.',
}
export function UploadPage() {
  const uploads = useUploads()
  const [batch, setBatch] = useState<typeof uploads | null>(null)
  const { photoFiles, pdfFiles, excelFiles } = batch ?? uploads
  const { setPhotoFiles, setPdfFiles, setExcelFiles, clearUploads } = uploads
  const { setPendingConnections, setPendingReport, connections } = useReview()
  const files = [...photoFiles, ...pdfFiles, ...excelFiles]
  const [status, setStatus] = useState<Record<string, Status>>({})
  const [notice, setNotice] = useState('')
  const running = batch !== null
  const [drag, setDrag] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const paused = useRef(false)
  const [pause, setPause] = useState(false)
  const navigate = useNavigate()
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  function setFiles(next: File[]) {
    setPhotoFiles(next.filter((f) => classify(f) === 'photo'))
    setPdfFiles(next.filter((f) => classify(f) === 'pdf'))
    setExcelFiles(next.filter((f) => classify(f) === 'excel'))
  }
  function add(incoming: FileList) {
    if (running) return
    const accepted = new Map(files.map((f) => [id(f), f]))
    const skipped: string[] = []
    for (const file of incoming) {
      if (!file.size || !classify(file) || accepted.has(id(file)))
        skipped.push(file.name)
      else accepted.set(id(file), file)
    }
    setFiles(Array.from(accepted.values()))
    setNotice(
      skipped.length
        ? 'Overgeslagen (dubbel, leeg of onbekend formaat) — ' +
            skipped.join(', ')
        : '',
    )
  }
  async function start() {
    if (active.current || !files.length) return
    const controller = new AbortController()
    active.current = controller
    setNotice('')
    setBatch(uploads)
    setStatus({})
    paused.current = false
    setPause(false)
    const done = new Set<File>()
    const warnings: string[] = []
    const bySource = { photo: 0, pdf: 0, excel: 0 }
    let cursor = 0
    async function worker() {
      while (!controller.signal.aborted && cursor < files.length) {
        if (paused.current) {
          await new Promise((r) => setTimeout(r, 200))
          continue
        }
        const file = files[cursor++]
        const update = (s: Status) =>
          setStatus((prev) => ({ ...prev, [id(file)]: s }))
        update({ progress: 0.05, message: 'Bestand lezen…' })
        try {
          const result = await processFile(file, controller.signal, update)
          if (controller.signal.aborted) return
          done.add(file)
          // Keep the full batch on screen, but only resume unfinished files on return.
          setFiles(files.filter((f) => !done.has(f)))
          if (result.warning) warnings.push(file.name + ' — ' + result.warning)
          bySource[classify(file)!] += result.connections.length
          setPendingConnections((prev) => [...prev, ...result.connections])

          update({ progress: 1, message: 'Klaar' })
        } catch (e) {
          if (controller.signal.aborted) return
          update({
            progress: 1,
            error: true,
            message:
              messages[(e as Error).message] ||
              'Lezen mislukt. Probeer een andere scan of foto.',
          })
        }
      }
    }
    await Promise.all(Array.from({ length: ai ? 2 : 1 }, worker))
    if (active.current !== controller) return
    active.current = null
    setBatch(null)
    setPause(false)
    setPendingReport({ bySource, warnings, errors: [] })
    if (done.size === files.length) navigate('/controle')
    else
      setNotice(
        (controller.signal.aborted ? 'Gestopt. ' : '') +
          done.size +
          ' van ' +
          files.length +
          ' bestanden verwerkt. Je kunt de rest opnieuw proberen.',
      )
  }
  const progress = files.length
    ? Math.round(
        (files.reduce((sum, f) => sum + (status[id(f)]?.progress || 0), 0) *
          100) /
          files.length,
      )
    : 0
  return (
    <div className="max-w-4xl mx-auto">
      <div className="toolbar">
        <div>
          <h1>Documenten uploaden</h1>
          <p>
            Kies je energiefacturen en contracten. Je kunt meerdere bestanden
            tegelijk toevoegen.
          </p>
        </div>
      </div>
      <section className="panel">
        <div
          className={
            'text-center border-2 border-dashed rounded-2xl px-3 py-10 ' +
            (drag
              ? 'bg-emerald-100 border-emerald-600'
              : 'bg-teal-50/50 border-teal-600/35')
          }
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            add(e.dataTransfer.files)
          }}
        >
          <CloudUpload size={40} className="mx-auto text-teal-700 mb-4" />
          <h3 className="hidden sm:block mb-4">Sleep je bestanden hierheen</h3>
          <button
            disabled={running}
            className="btn-primary mx-auto"
            onClick={() => input.current?.click()}
          >
            Upload bestanden
          </button>
          <input
            hidden
            ref={input}
            id="upload-files"
            aria-label="Bestanden"
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.heic,.heif,.webp,.pdf,.xlsx,.xls,.csv,.docx"
            onChange={(e) => {
              if (e.target.files) add(e.target.files)
              e.target.value = ''
            }}
          />
          <p className="text-sm mt-4">
            Foto’s, PDF, Excel, CSV of Word (.docx)
          </p>
        </div>
        <p className="text-sm my-4">
          {ai
            ? 'Bij verwerking wordt de inhoud van je bestanden gedeeld met de AI-dienst. Controleer daarna de gevonden gegevens.'
            : 'De bestanden worden in deze browser verwerkt.'}{' '}
          {demoMode && 'Gebruik in het voorbeeld alleen testbestanden.'}
        </p>
        {notice && (
          <div role="status" className="notice warn">
            {notice}
          </div>
        )}
        {files.length > 0 && (
          <>
            <div className="toolbar">
              <div>
                <h3>
                  {files.length} {files.length === 1 ? 'bestand' : 'bestanden'}
                </h3>
                <p>
                  {[
                    photoFiles.length
                      ? photoFiles.length === 1
                        ? '1 foto'
                        : photoFiles.length + ' foto’s'
                      : '',
                    pdfFiles.length ? pdfFiles.length + ' PDF' : '',
                    excelFiles.length
                      ? excelFiles.length + ' Excel / CSV / Word'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {running ? (
                <div className="row">
                  <button
                    className="btn-secondary"
                    onClick={() => {
                      paused.current = !paused.current
                      setPause(paused.current)
                    }}
                  >
                    {pause ? <Play size={16} /> : <Pause size={16} />}
                    {pause ? 'Hervatten' : 'Pauzeer'}
                  </button>
                  <button
                    className="btn-secondary danger"
                    onClick={() => active.current?.abort()}
                  >
                    <Square size={14} />
                    Stop
                  </button>
                </div>
              ) : (
                <div className="row">
                  <button
                    className="textlink"
                    onClick={() => {
                      clearUploads()
                      setNotice('')
                      setStatus({})
                    }}
                  >
                    Alles wissen
                  </button>
                  <button className="btn-primary" onClick={start}>
                    Start verwerking <ArrowRight size={17} />
                  </button>
                </div>
              )}
            </div>
            {running && (
              <div role="status">
                {pause
                  ? 'Wachtrij gepauzeerd. Lopende bestanden worden afgerond.'
                  : 'Bezig met verwerken'}{' '}
                · {progress}%
                <p className="text-sm my-1">
                  Blijf op deze pagina tot de verwerking klaar is.
                </p>
                <progress
                  className="w-full accent-teal-700"
                  max={100}
                  value={progress}
                />
              </div>
            )}
            <ul className="max-h-80 overflow-y-auto">
              {files.map((f) => {
                const state = status[id(f)]
                return (
                  <li
                    key={id(f)}
                    className="flex items-center gap-3 border-t py-3"
                  >
                    <FileText size={20} className="flex-none" />
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate">{f.name}</strong>
                      <p
                        className={
                          state?.error ? 'text-red-700 text-sm' : 'text-sm'
                        }
                      >
                        {state?.error || running
                          ? state?.message || 'Wacht'
                          : Math.ceil(f.size / 1024) + ' kB'}
                      </p>
                      {running && (
                        <progress
                          value={state?.progress || 0}
                          className="w-full h-2 accent-teal-700"
                        />
                      )}
                    </div>
                    {!running && (
                      <button
                        className="iconbtn"
                        aria-label={'Verwijder ' + f.name}
                        onClick={() => setFiles(files.filter((x) => x !== f))}
                      >
                        <X size={18} />
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
      {!running && (
        <div className="mt-4 row justify-between">
          <Link to="/connections/new" className="textlink">
            <PenLine size={17} />
            Handmatig toevoegen
          </Link>
          {!!connections.length && (
            <Link className="btn-primary" to="/controle">
              Naar controle <ArrowRight size={17} />
            </Link>
          )}
        </div>
      )}
    </div>
  )
}

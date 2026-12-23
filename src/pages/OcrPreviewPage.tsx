import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useReview } from '../contexts/reviewContext'
import { useUploads } from '../contexts/uploadContext'
import { isAbortError } from '../services/apiClient'
import {
  describeError,
  processFile,
  type FileKind,
  type ProcessResult,
} from '../services/documentProcessor'
import { mergeByEan } from '../utils/mergeConnections'

type FileStatus = {
  status: 'waiting' | 'processing' | 'done' | 'error' | 'stopped'
  progress: number
  message?: string
}

type Task = { key: string; kind: FileKind; file: File }

type Summary = {
  fileCount: number
  connectionCount: number
  mergedCount: number
  warnings: string[]
  failedCount: number
  stopped: boolean
}

const MAX_CONCURRENT_FILES = 3

const fileKey = (file: File) => `${file.name}-${file.lastModified}-${file.size}`

const plural = (count: number, singular: string, multiple: string) =>
  `${count} ${count === 1 ? singular : multiple}`

const STATUS_LABELS: Record<FileStatus['status'], string> = {
  waiting: 'Wacht',
  processing: 'Bezig',
  done: 'Klaar',
  error: 'Mislukt',
  stopped: 'Gestopt',
}

const BAR_COLORS: Record<FileStatus['status'], string> = {
  waiting: 'bg-slate-300',
  processing: 'bg-[var(--impact-blue)]',
  done: 'bg-emerald-500',
  error: 'bg-red-400',
  stopped: 'bg-amber-400',
}

export const OcrPreviewPage = () => {
  const { photoFiles, pdfFiles, excelFiles, setPhotoFiles, setPdfFiles, setExcelFiles } =
    useUploads()
  const { connections: pending, setPendingConnections, setPendingReport } = useReview()
  const navigate = useNavigate()
  const location = useLocation()
  const autoStart = Boolean((location.state as { autoStart?: boolean } | null)?.autoStart)
  const controllerRef = useRef<AbortController | null>(null)
  const [processing, setProcessing] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [statusMap, setStatusMap] = useState<Record<string, FileStatus>>({})
  const [summary, setSummary] = useState<Summary | null>(null)

  const tasks = useMemo<Task[]>(
    () => [
      ...photoFiles.map((file) => ({ key: fileKey(file), kind: 'photo' as const, file })),
      ...pdfFiles.map((file) => ({ key: fileKey(file), kind: 'pdf' as const, file })),
      ...excelFiles.map((file) => ({ key: fileKey(file), kind: 'excel' as const, file })),
    ],
    [photoFiles, pdfFiles, excelFiles],
  )
  const statusOf = (key: string): FileStatus => statusMap[key] ?? { status: 'waiting', progress: 0 }
  const todo = tasks.filter((task) => statusOf(task.key).status !== 'done')
  const hasFailed = tasks.some((task) => ['error', 'stopped'].includes(statusOf(task.key).status))
  const totalPercent = tasks.length
    ? Math.round((tasks.reduce((sum, task) => sum + statusOf(task.key).progress, 0) / tasks.length) * 100)
    : 0

  const removeFiles = useCallback(
    (keys: Set<string>) => {
      const keep = (files: File[]) => files.filter((file) => !keys.has(fileKey(file)))
      setPhotoFiles(keep)
      setPdfFiles(keep)
      setExcelFiles(keep)
    },
    [setPhotoFiles, setPdfFiles, setExcelFiles],
  )

  const start = useCallback(
    async (queue: Task[]) => {
      if (queue.length === 0 || controllerRef.current) return
      const controller = new AbortController()
      controllerRef.current = controller
      const { signal } = controller
      const setStatus = (key: string, status: FileStatus) =>
        setStatusMap((prev) => ({ ...prev, [key]: status }))

      setProcessing(true)
      setStopping(false)
      setSummary(null)
      setStatusMap((prev) => ({
        ...prev,
        ...Object.fromEntries(
          queue.map(({ key }) => [key, { status: 'waiting', progress: 0 } as FileStatus]),
        ),
      }))

      const results = new Map<string, ProcessResult>()
      const failed = new Set<string>()
      const waiting = [...queue]
      const work = async () => {
        for (let task = waiting.shift(); task && !signal.aborted; task = waiting.shift()) {
          const { key, kind, file } = task
          setStatus(key, { status: 'processing', progress: 0, message: 'Bestand openen' })
          try {
            const result = await processFile(kind, file, {
              signal,
              onProgress: (progress, message) => {
                if (!signal.aborted) setStatus(key, { status: 'processing', progress, message })
              },
            })
            signal.throwIfAborted()
            results.set(key, result)
            setStatus(key, {
              status: 'done',
              progress: 1,
              message: `${plural(result.connections.length, 'aansluiting', 'aansluitingen')} gevonden`,
            })
          } catch (error) {
            if (signal.aborted || isAbortError(error)) {
              setStatus(key, { status: 'stopped', progress: 0, message: 'Gestopt' })
            } else {
              failed.add(key)
              console.error(error)
              setStatus(key, { status: 'error', progress: 1, message: describeError(error) })
            }
          }
        }
      }
      await Promise.all(Array.from({ length: MAX_CONCURRENT_FILES }, work))

      // Volgorde van de bestanden aanhouden, niet die van het klaar zijn.
      const warnings: string[] = []
      const bySource = { photo: 0, pdf: 0, excel: 0 }
      const found = queue.flatMap(({ key, kind, file }) => {
        const result = results.get(key)
        if (!result) return []
        bySource[kind] += result.connections.length
        warnings.push(...result.warnings.map((warning) => `${file.name}: ${warning}`))
        if (result.connections.length === 0) {
          warnings.push(`${file.name}: geen aansluitingen gevonden.`)
        }
        return result.connections
      })
      const merged = mergeByEan(found)

      if (found.length > 0) {
        setPendingConnections((prev) => mergeByEan([...prev, ...merged.connections]).connections)
      }
      if (results.size > 0) {
        setPendingReport((prev) => ({
          errors: [],
          warnings: [...new Set([...(prev?.warnings ?? []), ...warnings])],
          bySource: {
            photo: (prev?.bySource.photo ?? 0) + bySource.photo,
            pdf: (prev?.bySource.pdf ?? 0) + bySource.pdf,
            excel: (prev?.bySource.excel ?? 0) + bySource.excel,
          },
        }))
      }

      // Alleen gelukte bestanden gaan uit de lijst; de rest kan opnieuw.
      removeFiles(new Set(results.keys()))
      const stopped = signal.aborted
      controllerRef.current = null
      setProcessing(false)
      setStopping(false)
      setSummary({
        fileCount: results.size,
        connectionCount: merged.connections.length,
        mergedCount: merged.mergedCount,
        warnings,
        failedCount: failed.size,
        stopped,
      })
      if (!stopped && failed.size === 0 && merged.connections.length > 0) navigate('/controle')
    },
    [navigate, removeFiles, setPendingConnections, setPendingReport],
  )

  // Direct beginnen na "Start verwerking", maar niet opnieuw bij verversen of terug.
  const initialTasks = useRef(tasks)
  useEffect(() => {
    if (!autoStart || initialTasks.current.length === 0) return
    const timer = setTimeout(() => {
      window.history.replaceState({ ...window.history.state, usr: null }, '')
      void start(initialTasks.current)
      initialTasks.current = []
    }, 0)
    return () => clearTimeout(timer)
  }, [autoStart, start])

  useEffect(() => () => controllerRef.current?.abort(), [])

  useEffect(() => {
    if (!processing) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [processing])

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Documenten lezen</h2>
            <p className="mt-1 text-sm text-slate-600" aria-live="polite">
              {processing
                ? `Bezig met ${plural(tasks.length, 'bestand', 'bestanden')}. Grote documenten kunnen een paar minuten duren. Laat deze pagina open.`
                : tasks.length > 0
                  ? `${plural(tasks.length, 'bestand', 'bestanden')} in de lijst.`
                  : 'Er staan geen bestanden klaar.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {processing ? (
              <button
                type="button"
                onClick={() => {
                  setStopping(true)
                  controllerRef.current?.abort()
                }}
                disabled={stopping}
                className="btn-secondary text-xs"
              >
                {stopping ? 'Stoppen...' : 'Stop'}
              </button>
            ) : (
              <>
                <Link to="/upload" className="btn-secondary text-xs">
                  Bestanden toevoegen
                </Link>
                {todo.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void start(todo)}
                    className={pending.length > 0 ? 'btn-secondary text-xs' : 'btn-primary text-xs'}
                  >
                    {hasFailed ? 'Opnieuw proberen' : 'Start verwerking'}
                  </button>
                )}
                {pending.length > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/controle')}
                    className="btn-primary text-xs"
                  >
                    Controleer {plural(pending.length, 'aansluiting', 'aansluitingen')}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {processing && (
          <div
            role="progressbar"
            aria-label="Totale voortgang"
            aria-valuenow={totalPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100"
          >
            <div
              className="h-2 rounded-full bg-[var(--impact-blue)] transition-[width] duration-500"
              style={{ width: `${totalPercent}%` }}
            />
          </div>
        )}

        {summary && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
              summary.failedCount > 0 || summary.stopped || summary.connectionCount === 0
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <p>
              {summary.stopped ? 'Gestopt. ' : ''}
              {plural(summary.connectionCount, 'aansluiting', 'aansluitingen')} gevonden in{' '}
              {plural(summary.fileCount, 'bestand', 'bestanden')}.
              {summary.mergedCount > 0 &&
                ` Dubbele EAN-codes zijn samengevoegd (${summary.mergedCount}).`}
              {summary.failedCount > 0 &&
                ` ${plural(summary.failedCount, 'bestand is', 'bestanden zijn')} mislukt; hieronder zie je waarom.`}
            </p>
            {summary.warnings.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {summary.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {tasks.length > 0 && (
        <ul className="space-y-3" aria-label="Bestanden">
          {tasks.map(({ key, file }) => {
            const status = statusOf(key)
            const percent = Math.round(status.progress * 100)
            return (
              <li
                key={key}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate font-medium" title={file.name}>
                    {file.name}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {status.status === 'processing' ? `${percent}%` : STATUS_LABELS[status.status]}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-1.5 rounded-full transition-[width] duration-500 ${BAR_COLORS[status.status]}`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p
                    className={`text-xs ${status.status === 'error' ? 'text-red-700' : 'text-slate-500'}`}
                  >
                    {status.message ?? 'In wachtrij'}
                  </p>
                  {!processing && (
                    <button
                      type="button"
                      aria-label={`Verwijder ${file.name}`}
                      onClick={() => removeFiles(new Set([key]))}
                      className="btn-ghost shrink-0"
                    >
                      Verwijder
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

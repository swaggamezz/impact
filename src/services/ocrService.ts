import * as Tesseract from 'tesseract.js'

// Alleen gebruikt met VITE_EXTRACT_PROVIDER=localOCR (hosting zonder server).
const OCR_LANGS = 'nld+eng'
const OCR_LANG_PATH = 'https://tessdata.projectnaptha.com/4.0.0'

let workerPromise: Promise<Tesseract.Worker> | null = null
let activeLogger: ((progress: number) => void) | undefined
let queue: Promise<unknown> = Promise.resolve()

const getWorker = () => {
  workerPromise ??= Tesseract.createWorker(OCR_LANGS, Tesseract.OEM.LSTM_ONLY, {
    langPath: OCR_LANG_PATH,
    logger: (message) => activeLogger?.(message.progress),
  }).then(async (worker) => {
    await worker.setParameters({ preserve_interword_spaces: '1' })
    return worker
  })
  // Na een mislukte start (geen internet) moet een volgende poging opnieuw kunnen beginnen.
  workerPromise.catch(() => {
    workerPromise = null
  })
  return workerPromise
}

/** Eén pagina tegelijk: de worker en de voortgang worden gedeeld. */
export const recognizeCanvas = (
  canvas: HTMLCanvasElement,
  onProgress?: (progress: number) => void,
): Promise<string> => {
  const run = async () => {
    const worker = await getWorker()
    activeLogger = onProgress
    try {
      return (await worker.recognize(canvas)).data.text ?? ''
    } finally {
      activeLogger = undefined
    }
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}

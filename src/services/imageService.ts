import { DocumentError } from './documentError'
import { canvasToJpeg } from './pdfService'

const MAX_LONG_EDGE = 2576

const isHeic = (file: File) =>
  /\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type)

const decode = async (file: File) => {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch (error) {
    // Alleen Safari kan HEIC zelf lezen; andere browsers hebben een decoder nodig.
    if (!isHeic(file)) throw error
    const { heicTo } = await import('heic-to')
    return heicTo({ blob: file, type: 'bitmap' })
  }
}

/** Zet een foto om naar een rechtopstaande JPEG in de hoogste zinvolle resolutie. */
export const prepareImage = async (file: File): Promise<{ blob: Blob; canvas: HTMLCanvasElement }> => {
  let bitmap: ImageBitmap
  try {
    bitmap = await decode(file)
  } catch {
    throw new DocumentError('Deze foto kan niet geopend worden. Gebruik JPG, PNG of HEIC.')
  }
  try {
    const scale = Math.min(1, MAX_LONG_EDGE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new DocumentError('Deze browser kan de foto niet verwerken.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { blob: await canvasToJpeg(canvas), canvas }
  } finally {
    bitmap.close()
  }
}

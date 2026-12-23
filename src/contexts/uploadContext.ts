import { createContext, useContext } from 'react'
interface UploadState {
  photoFiles: File[]
  pdfFiles: File[]
  excelFiles: File[]
}

export interface UploadContextValue extends UploadState {
  setPhotoFiles: (files: File[]) => void
  setPdfFiles: (files: File[]) => void
  setExcelFiles: (files: File[]) => void
  clearUploads: () => void
}

export const UploadContext = createContext<UploadContextValue | undefined>(
  undefined,
)
export const useUploads = () => {
  const ctx = useContext(UploadContext)
  if (!ctx) {
    throw new Error('useUploads must be used within UploadProvider')
  }
  return ctx
}

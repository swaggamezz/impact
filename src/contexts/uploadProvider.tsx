import { UploadContext, type UploadContextValue } from './uploadContext'
import type { ReactNode } from 'react'
import { useMemo, useState } from 'react'

export const UploadProvider = ({ children }: { children: ReactNode }) => {
  const [photoFiles, setPhotoFiles] = useState<File[]>([])
  const [pdfFiles, setPdfFiles] = useState<File[]>([])
  const [excelFiles, setExcelFiles] = useState<File[]>([])

  const value = useMemo<UploadContextValue>(
    () => ({
      photoFiles,
      pdfFiles,
      excelFiles,
      setPhotoFiles,
      setPdfFiles,
      setExcelFiles,
      clearUploads: () => {
        setPhotoFiles([])
        setPdfFiles([])
        setExcelFiles([])
      },
    }),
    [photoFiles, pdfFiles, excelFiles],
  )

  return (
    <UploadContext.Provider value={value}>{children}</UploadContext.Provider>
  )
}

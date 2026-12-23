import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'
import { AccessGate } from './components/AccessGate'
import { AppShell } from './components/AppShell'
import { ConnectionDetailPage } from './pages/ConnectionDetailPage'
import { HomePage } from './pages/HomePage'
import { OverviewPage } from './pages/OverviewPage'
import { ReviewPage } from './pages/ReviewPage'
import { UploadPage } from './pages/UploadPage'

// Deze pagina's laden zware bibliotheken; alleen ophalen als ze nodig zijn.
const OcrPreviewPage = lazy(() =>
  import('./pages/OcrPreviewPage').then((module) => ({ default: module.OcrPreviewPage })),
)
const ExportPage = lazy(() =>
  import('./pages/ExportPage').then((module) => ({ default: module.ExportPage })),
)

function App() {
  return (
    <AppShell>
      <AccessGate>
        <Suspense fallback={<p className="p-6 text-sm text-slate-500">Laden...</p>}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/ocr-preview" element={<OcrPreviewPage />} />
            <Route path="/controle" element={<ReviewPage />} />
            <Route path="/connections" element={<OverviewPage />} />
            <Route path="/connections/:id" element={<ConnectionDetailPage />} />
            <Route path="/export" element={<ExportPage />} />
            <Route path="/overzicht" element={<OverviewPage />} />
            <Route path="/aansluiting/:id" element={<ConnectionDetailPage />} />
          </Routes>
        </Suspense>
      </AccessGate>
    </AppShell>
  )
}

export default App

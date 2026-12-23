import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { AccessGate } from './components/AccessGate'
import { AppShell } from './components/AppShell'
const ConnectionDetailPage = lazy(() =>
  import('./pages/ConnectionDetailPage').then((m) => ({
    default: m.ConnectionDetailPage,
  })),
)
const EnergyPage = lazy(() => import('./pages/EnergyPage'))
const ExportPage = lazy(() =>
  import('./pages/ExportPage').then((m) => ({ default: m.ExportPage })),
)
import { HomePage } from './pages/HomePage'
import { OverviewPage } from './pages/OverviewPage'
const ReviewPage = lazy(() =>
  import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage })),
)
const UploadPage = lazy(() =>
  import('./pages/UploadPage').then((m) => ({ default: m.UploadPage })),
)

function App() {
  return (
    <AccessGate>
    <AppShell>
      <Suspense fallback={<p role="status">Even laden…</p>}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/upload" element={<UploadPage />} />
          <Route
            path="/ocr-preview"
            element={<Navigate to="/upload" replace />}
          />
          <Route path="/controle" element={<ReviewPage />} />
          <Route path="/connections" element={<OverviewPage />} />
          <Route path="/connections/:id" element={<ConnectionDetailPage />} />
          <Route path="/beheer" element={<EnergyPage />} />
          <Route path="/export" element={<ExportPage />} />
          <Route path="/overzicht" element={<OverviewPage />} />
          <Route path="/aansluiting/:id" element={<ConnectionDetailPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
    </AccessGate>
  )
}

export default App

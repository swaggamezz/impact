import {
  ReviewContext,
  type ReviewContextValue,
  type PendingReport,
  type PendingState,
} from './reviewContext'
import { demoMode } from '../services/storageService'
import { createDraftConnection } from '../models/connection'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import type { ConnectionDraft } from '../models/connection'

const STORAGE_KEY = demoMode ? 'impact.demo.pending' : 'impact-energy.pending'

function identity(c: ConnectionDraft) {
  const { id, createdAt, source } = createDraftConnection(c.source)
  return { id, createdAt, source }
}
const readStorage = (): PendingState => {
  if (typeof sessionStorage === 'undefined') {
    return { connections: [], report: null }
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return { connections: [], report: null }
    const parsed = JSON.parse(raw) as PendingState
    return {
      connections: Array.isArray(parsed.connections)
        ? parsed.connections.map((c) => (c.id ? c : { ...c, ...identity(c) }))
        : [],
      report: parsed.report ?? null,
    }
  } catch {
    return { connections: [], report: null }
  }
}

const writeStorage = (state: PendingState) => {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    sessionStorage.removeItem(STORAGE_KEY)
  }
}

export const ReviewProvider = ({ children }: { children: ReactNode }) => {
  const [initial] = useState(readStorage)
  const [connections, setConnections] = useState<ConnectionDraft[]>(
    initial.connections,
  )
  const [report, setReport] = useState<PendingReport | null>(initial.report)

  useEffect(() => {
    writeStorage({ connections, report })
  }, [connections, report])

  const value = useMemo<ReviewContextValue>(
    () => ({
      connections,
      report,
      setPendingConnections: setConnections,
      setPendingReport: (next) => setReport(next),
      clearPending: () => {
        setConnections([])
        setReport(null)
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.removeItem(STORAGE_KEY)
        }
      },
    }),
    [connections, report],
  )

  return (
    <ReviewContext.Provider value={value}>{children}</ReviewContext.Provider>
  )
}

import { createContext, useContext } from 'react'
import type { ConnectionDraft } from '../models/connection'
export type PendingReport = {
  warnings: string[]
  errors: string[]
  bySource: {
    photo: number
    pdf: number
    excel: number
  }
}

export type PendingState = {
  connections: ConnectionDraft[]
  report: PendingReport | null
}

export interface ReviewContextValue extends PendingState {
  setPendingConnections: (
    connections:
      | ConnectionDraft[]
      | ((prev: ConnectionDraft[]) => ConnectionDraft[]),
  ) => void
  setPendingReport: (report: PendingReport | null) => void
  clearPending: () => void
}

export const ReviewContext = createContext<ReviewContextValue | undefined>(
  undefined,
)
export const useReview = () => {
  const ctx = useContext(ReviewContext)
  if (!ctx) {
    throw new Error('useReview must be used within ReviewProvider')
  }
  return ctx
}

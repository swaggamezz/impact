import { useCallback, useEffect, useState } from 'react'
import type { ConnectionDraft } from '../models/connection'
import {
  clearAllConnections,
  deleteConnection,
  getAllConnections,
  saveConnection,
} from '../services/storageService'

export const useConnections = () => {
  const [connections, setConnections] = useState<ConnectionDraft[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const items = await getAllConnections()
    setConnections(items)
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    void getAllConnections().then((items) => {
      if (!active) return
      setConnections(items)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  const save = useCallback(
    async (connection: ConnectionDraft) => {
      await saveConnection(connection)
      await refresh()
    },
    [refresh],
  )

  const remove = useCallback(
    async (id: string) => {
      await deleteConnection(id)
      await refresh()
    },
    [refresh],
  )

  const reset = useCallback(async () => {
    await clearAllConnections()
    await refresh()
  }, [refresh])

  return {
    connections,
    loading,
    refresh,
    save,
    remove,
    reset,
  }
}

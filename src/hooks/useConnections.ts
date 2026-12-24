import { useCallback, useEffect, useState } from 'react'
import type { ConnectionDraft } from '../models/connection'
import {
  clearAllConnections,
  deleteConnection,
  getAllConnections,
  saveConnection,
  STORAGE_EVENT,
} from '../services/storageService'

export const useConnections = () => {
  const [connections, setConnections] = useState<ConnectionDraft[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    setLoading(true)
    const items = await getAllConnections()
    setConnections(items)
    setLoading(false)
  }, [])

  useEffect(() => {
    let disposed = false
    const load = () =>
      void getAllConnections().then((data) => {
        if (!disposed) {
          setConnections(data)
          setLoading(false)
        }
      })
    // Een ander apparaat heeft iets gewijzigd: direct laten zien.
    const onChange = (event: Event) => {
      if ((event as CustomEvent).detail === 'sync') load()
    }
    load()
    window.addEventListener(STORAGE_EVENT, onChange)
    return () => {
      disposed = true
      window.removeEventListener(STORAGE_EVENT, onChange)
    }
  }, [refresh])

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

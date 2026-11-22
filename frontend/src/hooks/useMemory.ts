import { useCallback, useRef, useState } from 'react'
import {
  type Memory,
  listMemories,
  addMemory as apiAddMemory,
  updateMemory as apiUpdateMemory,
  deleteMemory as apiDeleteMemory,
  clearAllMemories as apiClearAll,
  getMemoryEnabled,
  setMemoryEnabled,
} from '../api/client'

export function useMemory() {
  const [memories, setMemories] = useState<Memory[]>([])
  const [memoryEnabled, setMemoryEnabled_] = useState(true)
  const [newMemoryCount, setNewMemoryCount] = useState(0)
  const prevCountRef = useRef(0)

  const loadMemories = useCallback(async () => {
    try {
      const [mems, enabled] = await Promise.all([listMemories(), getMemoryEnabled()])
      setMemories(mems)
      setMemoryEnabled_(enabled)
      return mems
    } catch {
      return memories
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /** Call after a chat ends to detect newly saved memories */
  const checkNewMemories = useCallback(async () => {
    try {
      const mems = await listMemories()
      const diff = mems.length - prevCountRef.current
      setMemories(mems)
      if (diff > 0) {
        setNewMemoryCount(diff)
        return diff
      }
    } catch {
      // silent
    }
    return 0
  }, [])

  const snapshotCount = useCallback((count: number) => {
    prevCountRef.current = count
  }, [])

  const resetNewCount = useCallback(() => {
    setNewMemoryCount(0)
    prevCountRef.current = memories.length
  }, [memories.length])

  const addMemory = useCallback(async (content: string) => {
    const mem = await apiAddMemory(content)
    setMemories(prev => [mem, ...prev])
    prevCountRef.current += 1
  }, [])

  const editMemory = useCallback(async (id: string, content: string) => {
    await apiUpdateMemory(id, content)
    setMemories(prev => prev.map(m => m.id === id ? { ...m, content, updated_at: new Date().toISOString() } : m))
  }, [])

  const removeMemory = useCallback(async (id: string) => {
    await apiDeleteMemory(id)
    setMemories(prev => prev.filter(m => m.id !== id))
    prevCountRef.current = Math.max(0, prevCountRef.current - 1)
  }, [])

  const clearAllMemories = useCallback(async () => {
    await apiClearAll()
    setMemories([])
    prevCountRef.current = 0
  }, [])

  const toggleMemory = useCallback(async () => {
    const next = !memoryEnabled
    await setMemoryEnabled(next)
    setMemoryEnabled_(next)
  }, [memoryEnabled])

  return {
    memories,
    memoryEnabled,
    newMemoryCount,
    loadMemories,
    checkNewMemories,
    snapshotCount,
    resetNewCount,
    addMemory,
    editMemory,
    removeMemory,
    clearAllMemories,
    toggleMemory,
  }
}

import { useCallback, useRef, useState } from 'react'
import {
  createSession,
  listSessions,
  listSessionDebates,
  startDebate,
  cancelDebate,
  deleteSession as apiDeleteSession,
  renameSession,
  connectToStream,
  getDebateResult,
} from '../api/client'
import type { AgentResponse, ChatSession, FinalReport } from '../api/client'

export interface UserMessage {
  type: 'user'
  id: string
  topic: string
}

export interface DebateMessageData {
  type: 'debate'
  id: string           // debate_id
  topic: string
  status: 'streaming' | 'complete' | 'error' | 'cancelled'
  currentRound: number
  totalRounds: number
  responses: AgentResponse[]
  synthesizing: boolean
  synthesisText: string
  finalReport: FinalReport | null
  error: string | null
}

export type ChatMessage = UserMessage | DebateMessageData

const MAX_RECONNECTS = 3
const RECONNECT_DELAY_MS = 2000

export function useChat() {
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  // Track which session has an active debate (null = none running)
  const [debatingSessionId, setDebatingSessionId] = useState<string | null>(null)

  const esRef = useRef<EventSource | null>(null)
  const activeDebateIdRef = useRef<string | null>(null)
  const reconnectsRef = useRef(0)
  const isDebatingRef = useRef(false)          // used by reconnect logic
  const displayedSessionIdRef = useRef<string | null>(null)
  const debatingSessionIdRef = useRef<string | null>(null)  // mirror for callbacks

  const updateDebateMessage = useCallback((debateId: string, patch: Partial<DebateMessageData>) => {
    setMessages(prev => prev.map(m =>
      m.type === 'debate' && m.id === debateId ? { ...m, ...patch } : m
    ))
  }, [])

  const clearDebating = useCallback(() => {
    setDebatingSessionId(null)
    debatingSessionIdRef.current = null
    isDebatingRef.current = false
  }, [])

  const attachStream = useCallback((debateId: string, rounds: number) => {
    esRef.current?.close()

    const es = connectToStream(
      debateId,
      (msg) => {
        reconnectsRef.current = 0
        switch (msg.type) {
          case 'round_start':
            updateDebateMessage(debateId, { currentRound: msg.data.round })
            break
          case 'agent_response':
            setMessages(prev => prev.map(m => {
              if (m.type !== 'debate' || m.id !== debateId) return m
              return {
                ...m,
                responses: [...m.responses, {
                  agent: msg.data.agent,
                  round: msg.data.round,
                  content: msg.data.content,
                  error: msg.data.error ?? false,
                }],
              }
            }))
            break
          case 'synthesis_start':
            updateDebateMessage(debateId, { synthesizing: true, synthesisText: '' })
            break
          case 'synthesis_chunk':
            setMessages(prev => prev.map(m => {
              if (m.type !== 'debate' || m.id !== debateId) return m
              return { ...m, synthesisText: m.synthesisText + msg.data.text }
            }))
            break
          case 'final_report':
            updateDebateMessage(debateId, {
              synthesizing: false,
              synthesisText: '',
              finalReport: msg.data as FinalReport,
              status: 'complete',
            })
            clearDebating()
            es.close()
            break
          case 'error':
            updateDebateMessage(debateId, {
              error: msg.data.message ?? 'Unknown error',
              status: 'error',
            })
            clearDebating()
            es.close()
            break
        }
      },
      async () => {
        if (!isDebatingRef.current) return
        if (reconnectsRef.current >= MAX_RECONNECTS) {
          updateDebateMessage(debateId, { error: 'Connection lost', status: 'error' })
          clearDebating()
          return
        }
        reconnectsRef.current++
        await new Promise(r => setTimeout(r, RECONNECT_DELAY_MS))
        try {
          const result = await getDebateResult(debateId)
          if (result.status === 'complete' || result.status === 'error' || result.status === 'cancelled') {
            updateDebateMessage(debateId, {
              responses: result.rounds.flatMap(r => r.responses),
              finalReport: result.final_report,
              status: result.status as 'complete' | 'error' | 'cancelled',
            })
            clearDebating()
            return
          }
          updateDebateMessage(debateId, {
            responses: result.rounds.flatMap(r => r.responses),
          })
          attachStream(debateId, rounds)
        } catch {
          updateDebateMessage(debateId, { error: 'Connection lost', status: 'error' })
          clearDebating()
        }
      },
    )
    esRef.current = es
  }, [updateDebateMessage, clearDebating])

  const refreshSessions = useCallback(async () => {
    try {
      const list = await listSessions()
      setSessions(list)
    } catch { /* ignore */ }
  }, [])

  const newSession = useCallback(async () => {
    const session = await createSession('New Chat')
    await refreshSessions()
    setCurrentSessionId(session.session_id)
    // Don't clear messages or touch the stream — any running debate continues uninterrupted.
    // Messages will reset naturally when the user sends their first topic in the new session.
  }, [refreshSessions])

  const selectSession = useCallback(async (sessionId: string) => {
    // Don't close the stream — a debate in another session should keep running.
    // Only cancel the stream if we're switching away from the actively debating session.
    if (debatingSessionIdRef.current && debatingSessionIdRef.current !== sessionId) {
      // Keep stream alive — debate continues in background
    }

    setCurrentSessionId(sessionId)
    setMessages([])  // clear immediately so stale content doesn't linger
    displayedSessionIdRef.current = sessionId
    try {
      const debates = await listSessionDebates(sessionId)
      const loaded: ChatMessage[] = []
      for (const d of debates) {
        loaded.push({ type: 'user', id: `user-${d.debate_id}`, topic: d.topic })
        const result = await getDebateResult(d.debate_id)
        loaded.push({
          type: 'debate',
          id: d.debate_id,
          topic: d.topic,
          status: result.status === 'complete' ? 'complete'
            : result.status === 'error' ? 'error'
            : result.status === 'cancelled' ? 'cancelled'
            : 'complete',
          currentRound: result.rounds.length || 1,
          totalRounds: result.rounds.length || 1,
          responses: result.rounds.flatMap(r => r.responses),
          synthesizing: false,
          synthesisText: '',
          finalReport: result.final_report,
          error: null,
        })
      }
      setMessages(loaded)
    } catch { /* ignore */ }
  }, [])

  const sendTopic = useCallback(async (topic: string, rounds: number, agents?: string[], modelOverrides?: Record<string, string>) => {
    let sessionId = currentSessionId

    // Create session if none exists
    if (!sessionId) {
      const session = await createSession(topic)
      sessionId = session.session_id
      setCurrentSessionId(sessionId)
      await refreshSessions()
    } else {
      // Rename session to the first topic if it still has the default title
      const session = sessions.find(s => s.session_id === sessionId)
      if (session && session.debate_count === 0) {
        try {
          await renameSession(sessionId, topic)
        } catch { /* ignore — cosmetic only */ }
        await refreshSessions()
      }
    }

    const userMsg: UserMessage = {
      type: 'user',
      id: `user-${Date.now()}`,
      topic,
    }

    // Placeholder debate message
    const debateMsg: DebateMessageData = {
      type: 'debate',
      id: '',  // will be filled in after API call
      topic,
      status: 'streaming',
      currentRound: 1,
      totalRounds: rounds,
      responses: [],
      synthesizing: false,
      synthesisText: '',
      finalReport: null,
      error: null,
    }

    // If we're in a freshly created session (not yet displayed), reset messages
    if (displayedSessionIdRef.current !== sessionId) {
      setMessages([userMsg, debateMsg])
      displayedSessionIdRef.current = sessionId
    } else {
      setMessages(prev => [...prev, userMsg, debateMsg])
    }

    setDebatingSessionId(sessionId)
    debatingSessionIdRef.current = sessionId
    isDebatingRef.current = true
    reconnectsRef.current = 0

    try {
      const debateId = await startDebate(topic, rounds, sessionId, agents, modelOverrides)
      activeDebateIdRef.current = debateId

      // Fill in the real debate_id
      setMessages(prev => prev.map(m =>
        m.type === 'debate' && m.id === '' ? { ...m, id: debateId } : m
      ))

      attachStream(debateId, rounds)
      await refreshSessions()
    } catch (err) {
      setMessages(prev => prev.map(m =>
        m.type === 'debate' && m.id === ''
          ? { ...m, id: `err-${Date.now()}`, error: err instanceof Error ? err.message : String(err), status: 'error' }
          : m
      ))
      clearDebating()
    }
  }, [currentSessionId, sessions, attachStream, refreshSessions, clearDebating])

  const renameSessionById = useCallback(async (sessionId: string, title: string) => {
    try {
      await renameSession(sessionId, title)
      await refreshSessions()
    } catch { /* ignore */ }
  }, [refreshSessions])

  const deleteSession = useCallback(async (sessionId: string) => {
    try {
      await apiDeleteSession(sessionId)
    } catch { /* ignore */ }
    // If deleted session was active, clear the view
    if (sessionId === currentSessionId) {
      esRef.current?.close()
      clearDebating()
      setCurrentSessionId(null)
      setMessages([])
      displayedSessionIdRef.current = null
    }
    await refreshSessions()
  }, [currentSessionId, refreshSessions, clearDebating])

  const cancel = useCallback(async () => {
    const id = activeDebateIdRef.current
    esRef.current?.close()
    if (id) {
      try { await cancelDebate(id) } catch { /* ignore */ }
      updateDebateMessage(id, { error: 'Debate cancelled', status: 'cancelled' })
    }
    clearDebating()
  }, [updateDebateMessage, clearDebating])

  // isDebating is true only when the CURRENTLY VIEWED session has an active debate
  const isDebating = debatingSessionId === currentSessionId && debatingSessionId !== null

  return {
    sessions,
    currentSessionId,
    messages,
    isDebating,
    refreshSessions,
    newSession,
    selectSession,
    sendTopic,
    cancel,
    deleteSession,
    renameSession: renameSessionById,
  }
}

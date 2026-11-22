import { useCallback, useRef, useState } from 'react'
import {
  createSession,
  listSessions,
  listSessionMessages,
  sendChat,
  cancelChat,
  deleteSession as apiDeleteSession,
  renameSession,
  connectToChatStream,
  connectToResumeStream,
  resumeDebate as apiResumeDebate,
  getDebateResult,
  getDirectResult,
} from '../api/client'
import type { AgentResponse, AttachmentItem, ChatSession, FinalReport } from '../api/client'

export interface AttachmentPreview {
  kind: 'image' | 'text'
  name: string
  dataUrl: string   // "data:image/...;base64,..." for images; empty for text files
}

export interface UserMessage {
  type: 'user'
  id: string
  topic: string
  attachments?: AttachmentPreview[]
}

export interface RoutingMessageData {
  type: 'routing'
  id: string   // message_id
  topic: string
  error: string | null
}

export interface DebateMessageData {
  type: 'debate'
  id: string           // debate_id (set after router_decision)
  messageId: string    // chat message_id (for stream reconnect + cancel)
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

export interface DirectMessageData {
  type: 'direct'
  id: string   // message_id
  topic: string
  status: 'streaming' | 'complete' | 'error'
  text: string
  error: string | null
}

export type ChatMessage = UserMessage | RoutingMessageData | DebateMessageData | DirectMessageData

const MAX_RECONNECTS = 3
const RECONNECT_DELAY_MS = 2000

export function useChat() {
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [debatingSessionId, setDebatingSessionId] = useState<string | null>(null)

  const esRef = useRef<EventSource | null>(null)
  // message_id from /chat endpoint (used for stream + cancel)
  const activeMsgIdRef = useRef<string | null>(null)
  // debate_id once routing resolves to debate mode
  const activeDebateIdRef = useRef<string | null>(null)
  const reconnectsRef = useRef(0)
  const isActiveRef = useRef(false)
  const displayedSessionIdRef = useRef<string | null>(null)
  const debatingSessionIdRef = useRef<string | null>(null)

  const clearActive = useCallback(() => {
    setDebatingSessionId(null)
    debatingSessionIdRef.current = null
    isActiveRef.current = false
    activeMsgIdRef.current = null
    activeDebateIdRef.current = null
  }, [])

  const updateDebateMessage = useCallback((debateId: string, patch: Partial<DebateMessageData>) => {
    setMessages(prev => prev.map(m =>
      m.type === 'debate' && m.id === debateId ? { ...m, ...patch } : m
    ))
  }, [])

  const updateDirectMessage = useCallback((msgId: string, patch: Partial<DirectMessageData>) => {
    setMessages(prev => prev.map(m =>
      m.type === 'direct' && m.id === msgId ? { ...m, ...patch } : m
    ))
  }, [])

  const attachChatStream = useCallback((messageId: string, rounds: number, sessionId: string | null) => {
    esRef.current?.close()

    const es = connectToChatStream(
      messageId,
      (msg) => {
        reconnectsRef.current = 0

        switch (msg.type) {
          case 'router_decision': {
            const { mode, debate_id } = msg.data
            if (mode === 'debate' && debate_id) {
              activeDebateIdRef.current = debate_id
              // Upgrade routing placeholder → debate placeholder
              setMessages(prev => prev.map(m => {
                if (m.type === 'routing' && m.id === messageId) {
                  const dm: DebateMessageData = {
                    type: 'debate',
                    id: debate_id,
                    messageId,
                    topic: m.topic,
                    status: 'streaming',
                    currentRound: 1,
                    totalRounds: rounds,
                    responses: [],
                    synthesizing: false,
                    synthesisText: '',
                    finalReport: null,
                    error: null,
                  }
                  return dm
                }
                return m
              }))
            } else if (mode === 'direct') {
              // Upgrade routing placeholder → direct placeholder
              setMessages(prev => prev.map(m => {
                if (m.type === 'routing' && m.id === messageId) {
                  const dm: DirectMessageData = {
                    type: 'direct',
                    id: messageId,
                    topic: m.topic,
                    status: 'streaming',
                    text: '',
                    error: null,
                  }
                  return dm
                }
                return m
              }))
            }
            break
          }

          case 'round_start':
            updateDebateMessage(activeDebateIdRef.current!, { currentRound: msg.data.round })
            break

          case 'agent_response':
            setMessages(prev => prev.map(m => {
              if (m.type !== 'debate' || m.id !== activeDebateIdRef.current) return m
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
            updateDebateMessage(activeDebateIdRef.current!, { synthesizing: true, synthesisText: '' })
            break

          case 'synthesis_chunk':
            setMessages(prev => prev.map(m => {
              if (m.type !== 'debate' || m.id !== activeDebateIdRef.current) return m
              return { ...m, synthesisText: m.synthesisText + msg.data.text }
            }))
            break

          case 'direct_chunk':
            updateDirectMessage(messageId, { text: msg.data.text })
            break

          case 'direct_end':
            updateDirectMessage(messageId, { status: 'complete' })
            clearActive()
            es.close()
            break

          case 'final_report':
            updateDebateMessage(activeDebateIdRef.current!, {
              synthesizing: false,
              synthesisText: '',
              finalReport: msg.data as FinalReport,
              status: 'complete',
            })
            clearActive()
            es.close()
            break

          case 'error':
            // Could be routing, debate, or direct phase
            setMessages(prev => prev.map(m => {
              if (m.type === 'routing' && m.id === messageId) {
                return { ...m, error: msg.data.message ?? 'Unknown error' }
              }
              if (m.type === 'debate' && m.id === activeDebateIdRef.current) {
                return { ...m, error: msg.data.message ?? 'Unknown error', status: 'error' as const }
              }
              if (m.type === 'direct' && m.id === messageId) {
                return { ...m, error: msg.data.message ?? 'Unknown error', status: 'error' as const }
              }
              return m
            }))
            clearActive()
            es.close()
            break
        }
      },
      async () => {
        if (!isActiveRef.current) return
        if (reconnectsRef.current >= MAX_RECONNECTS) {
          // Give up — try to fetch stored result
          const debateId = activeDebateIdRef.current
          if (debateId) {
            try {
              const result = await getDebateResult(debateId)
              if (result.status === 'complete' || result.status === 'error' || result.status === 'cancelled') {
                updateDebateMessage(debateId, {
                  responses: result.rounds.flatMap(r => r.responses),
                  finalReport: result.final_report,
                  status: result.status as 'complete' | 'error' | 'cancelled',
                })
                clearActive()
                return
              }
            } catch { /* ignore */ }
          } else {
            try {
              const result = await getDirectResult(messageId)
              if (result.status === 'complete' || result.status === 'error') {
                updateDirectMessage(messageId, { text: result.content, status: result.status as 'complete' | 'error' })
                clearActive()
                return
              }
            } catch { /* ignore */ }
          }
          setMessages(prev => prev.map(m => {
            if ((m.type === 'routing' || m.type === 'direct') && m.id === messageId) {
              return { ...m, error: 'Connection lost', ...(m.type === 'direct' ? { status: 'error' as const } : {}) }
            }
            if (m.type === 'debate' && m.id === activeDebateIdRef.current) {
              return { ...m, error: 'Connection lost', status: 'error' as const }
            }
            return m
          }))
          clearActive()
          return
        }
        reconnectsRef.current++
        await new Promise(r => setTimeout(r, RECONNECT_DELAY_MS))
        attachChatStream(messageId, rounds, sessionId)
      },
    )
    esRef.current = es
  }, [updateDebateMessage, updateDirectMessage, clearActive])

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
    setMessages([])
    displayedSessionIdRef.current = session.session_id
  }, [refreshSessions])

  const selectSession = useCallback(async (sessionId: string) => {
    setCurrentSessionId(sessionId)
    setMessages([])
    displayedSessionIdRef.current = sessionId
    try {
      const items = await listSessionMessages(sessionId)
      const loaded: ChatMessage[] = []
      for (const item of items) {
        loaded.push({ type: 'user', id: `user-${item.id}`, topic: item.topic })

        if (item.item_type === 'debate') {
          const result = await getDebateResult(item.id)
          const isIncomplete = result.status === 'error' || result.status === 'cancelled'
          loaded.push({
            type: 'debate',
            id: item.id,
            messageId: item.id,  // best-effort: message_id not stored separately
            topic: item.topic,
            status: result.status === 'complete' ? 'complete'
              : result.status === 'error' ? 'error'
              : result.status === 'cancelled' ? 'cancelled'
              : 'complete',
            currentRound: result.rounds.length || 1,
            totalRounds: isIncomplete
              ? (result.total_rounds ?? Math.max(result.rounds.length + 1, 3))
              : (result.total_rounds ?? result.rounds.length ?? 1),
            responses: result.rounds.flatMap(r => r.responses),
            synthesizing: false,
            synthesisText: '',
            finalReport: result.final_report,
            error: null,
          })
        } else {
          const result = await getDirectResult(item.id)
          loaded.push({
            type: 'direct',
            id: item.id,
            topic: item.topic,
            status: result.status === 'complete' ? 'complete' : 'error',
            text: result.content,
            error: null,
          })
        }
      }
      setMessages(loaded)
    } catch { /* ignore */ }
  }, [])

  const sendTopic = useCallback(async (
    topic: string,
    rounds: number,
    agents?: string[],
    modelOverrides?: Record<string, string>,
    attachments?: AttachmentItem[],
    attachmentPreviews?: AttachmentPreview[],
  ) => {
    let sessionId = currentSessionId

    if (!sessionId) {
      const session = await createSession(topic)
      sessionId = session.session_id
      setCurrentSessionId(sessionId)
      await refreshSessions()
    } else {
      const session = sessions.find(s => s.session_id === sessionId)
      if (session && session.title === 'New Chat') {
        try {
          await renameSession(sessionId, topic)
        } catch { /* ignore */ }
        await refreshSessions()
      }
    }

    const userMsg: UserMessage = {
      type: 'user',
      id: `user-${Date.now()}`,
      topic,
      attachments: attachmentPreviews?.length ? attachmentPreviews : undefined,
    }

    const routingMsg: RoutingMessageData = {
      type: 'routing',
      id: '',  // filled after API call
      topic,
      error: null,
    }

    if (displayedSessionIdRef.current !== sessionId) {
      setMessages([userMsg, routingMsg])
      displayedSessionIdRef.current = sessionId
    } else {
      setMessages(prev => [...prev, userMsg, routingMsg])
    }

    setDebatingSessionId(sessionId)
    debatingSessionIdRef.current = sessionId
    isActiveRef.current = true
    reconnectsRef.current = 0
    activeDebateIdRef.current = null

    try {
      const messageId = await sendChat(topic, rounds, sessionId, agents, modelOverrides, attachments)
      activeMsgIdRef.current = messageId

      setMessages(prev => prev.map(m =>
        m.type === 'routing' && m.id === '' ? { ...m, id: messageId } : m
      ))

      attachChatStream(messageId, rounds, sessionId)
      await refreshSessions()
    } catch (err) {
      setMessages(prev => prev.map(m =>
        m.type === 'routing' && m.id === ''
          ? { ...m, id: `err-${Date.now()}`, error: err instanceof Error ? err.message : String(err) }
          : m
      ))
      clearActive()
    }
  }, [currentSessionId, sessions, attachChatStream, refreshSessions, clearActive])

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
    if (sessionId === currentSessionId) {
      esRef.current?.close()
      clearActive()
      setCurrentSessionId(null)
      setMessages([])
      displayedSessionIdRef.current = null
    }
    await refreshSessions()
  }, [currentSessionId, refreshSessions, clearActive])

  const cancel = useCallback(async () => {
    const msgId = activeMsgIdRef.current
    esRef.current?.close()
    if (msgId) {
      try { await cancelChat(msgId) } catch { /* ignore */ }
      // Mark whatever is in progress as cancelled/error
      setMessages(prev => prev.map(m => {
        if (m.type === 'routing' && m.id === msgId) {
          return { ...m, error: 'Cancelled' }
        }
        if (m.type === 'debate' && m.messageId === msgId) {
          return { ...m, error: 'Cancelled', status: 'cancelled' as const }
        }
        if (m.type === 'direct' && m.id === msgId) {
          return { ...m, error: 'Cancelled', status: 'error' as const }
        }
        return m
      }))
    }
    clearActive()
  }, [clearActive])

  const resumeDebate = useCallback(async (debateId: string) => {
    // Patch the existing debate message to streaming state
    setMessages(prev => prev.map(m =>
      m.type === 'debate' && m.id === debateId
        ? { ...m, status: 'streaming' as const, error: null, synthesizing: false, synthesisText: '' }
        : m
    ))
    setDebatingSessionId(currentSessionId)
    debatingSessionIdRef.current = currentSessionId
    isActiveRef.current = true
    activeDebateIdRef.current = debateId

    try {
      await apiResumeDebate(debateId)
    } catch (err) {
      updateDebateMessage(debateId, {
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      })
      clearActive()
      return
    }

    const es = connectToResumeStream(
      debateId,
      (msg) => {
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
            clearActive()
            es.close()
            break

          case 'error':
            updateDebateMessage(debateId, {
              status: 'error',
              error: msg.data.message ?? 'Unknown error',
            })
            clearActive()
            es.close()
            break
        }
      },
      () => {
        updateDebateMessage(debateId, { status: 'error', error: 'Connection lost during resume' })
        clearActive()
      },
    )
    esRef.current = es
  }, [currentSessionId, updateDebateMessage, clearActive])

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
    resumeDebate,
  }
}

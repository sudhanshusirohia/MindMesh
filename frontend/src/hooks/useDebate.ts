import { useCallback, useRef, useState } from 'react'
import {
  startDebate,
  cancelDebate,
  connectToStream,
  getDebateResult,
} from '../api/client'
import type { AgentResponse, FinalReport } from '../api/client'

export type Phase = 'idle' | 'starting' | 'debating' | 'done' | 'history' | 'viewing'

const MAX_RECONNECTS = 3
const RECONNECT_DELAY_MS = 2000

export function useDebate() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [topic, setTopic] = useState('')
  const [totalRounds, setTotalRounds] = useState(3)
  const [currentRound, setCurrentRound] = useState(1)
  const [responses, setResponses] = useState<AgentResponse[]>([])
  const [synthesizing, setSynthesizing] = useState(false)
  const [synthesisText, setSynthesisText] = useState('')
  const [finalReport, setFinalReport] = useState<FinalReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  const esRef = useRef<EventSource | null>(null)
  const debateIdRef = useRef<string | null>(null)
  const reconnectsRef = useRef(0)
  const phaseRef = useRef<Phase>('idle')

  // Keep phaseRef in sync so closure callbacks can read latest phase
  const updatePhase = (p: Phase) => {
    phaseRef.current = p
    setPhase(p)
  }

  const attachStream = useCallback((debateId: string) => {
    esRef.current?.close()

    const es = connectToStream(
      debateId,
      (msg) => {
        reconnectsRef.current = 0  // reset on successful message
        switch (msg.type) {
          case 'round_start':
            setCurrentRound(msg.data.round)
            break
          case 'agent_response':
            setResponses(prev => [...prev, {
              agent: msg.data.agent,
              round: msg.data.round,
              content: msg.data.content,
              error: msg.data.error ?? false,
            }])
            break
          case 'synthesis_start':
            setSynthesizing(true)
            setSynthesisText('')
            break
          case 'synthesis_chunk':
            setSynthesisText(prev => prev + msg.data.text)
            break
          case 'final_report':
            setSynthesizing(false)
            setSynthesisText('')
            setFinalReport(msg.data as FinalReport)
            updatePhase('done')
            es.close()
            break
          case 'error':
            setError(msg.data.message ?? 'Unknown error')
            updatePhase('done')
            es.close()
            break
        }
      },
      async () => {
        if (phaseRef.current !== 'debating') return
        if (reconnectsRef.current >= MAX_RECONNECTS) {
          setError('Connection lost — could not reconnect')
          updatePhase('done')
          return
        }
        reconnectsRef.current++
        await new Promise(r => setTimeout(r, RECONNECT_DELAY_MS))

        // Sync state from API then reconnect stream
        try {
          const result = await getDebateResult(debateId)
          if (result.status === 'complete' || result.status === 'error' || result.status === 'cancelled') {
            const flat = result.rounds.flatMap(r => r.responses)
            setResponses(flat)
            setFinalReport(result.final_report)
            updatePhase('done')
            return
          }
          // Still running — patch in any rounds we missed and reconnect
          const flat = result.rounds.flatMap(r => r.responses)
          setResponses(flat)
          attachStream(debateId)
        } catch {
          setError('Connection lost — could not reconnect')
          updatePhase('done')
        }
      },
    )
    esRef.current = es
  }, [])

  const start = useCallback(async (t: string, rounds: number) => {
    updatePhase('starting')
    setTopic(t)
    setTotalRounds(rounds)
    setCurrentRound(1)
    setResponses([])
    setSynthesizing(false)
    setSynthesisText('')
    setFinalReport(null)
    setError(null)
    reconnectsRef.current = 0

    try {
      const debateId = await startDebate(t, rounds)
      debateIdRef.current = debateId
      updatePhase('debating')
      attachStream(debateId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      updatePhase('idle')
    }
  }, [attachStream])

  const cancel = useCallback(async () => {
    const id = debateIdRef.current
    if (!id) return
    esRef.current?.close()
    try {
      await cancelDebate(id)
    } catch { /* ignore */ }
    setError('Debate cancelled')
    updatePhase('done')
  }, [])

  const reset = useCallback(() => {
    esRef.current?.close()
    esRef.current = null
    debateIdRef.current = null
    updatePhase('idle')
    setTopic('')
    setResponses([])
    setSynthesizing(false)
    setSynthesisText('')
    setFinalReport(null)
    setError(null)
  }, [])

  const openHistory = useCallback(() => updatePhase('history'), [])

  const viewDebate = useCallback(async (debateId: string) => {
    try {
      const result = await getDebateResult(debateId)
      setTopic(result.topic)
      setTotalRounds(result.rounds.length || 1)
      setCurrentRound(result.rounds.length || 1)
      setResponses(result.rounds.flatMap(r => r.responses))
      setSynthesizing(false)
      setSynthesisText('')
      setFinalReport(result.final_report)
      setError(null)
      updatePhase('viewing')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  return {
    phase,
    topic,
    totalRounds,
    currentRound,
    responses,
    synthesizing,
    synthesisText,
    finalReport,
    error,
    debateId: debateIdRef.current,
    start,
    cancel,
    reset,
    openHistory,
    viewDebate,
  }
}

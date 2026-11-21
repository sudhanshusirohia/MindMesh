import React, { useEffect, useRef } from 'react'
import AgentCard from './AgentCard'
import FinalReportComponent from './FinalReport'
import type { AgentResponse, FinalReport } from '../api/client'

interface Props {
  topic: string
  responses: AgentResponse[]
  currentRound: number
  totalRounds: number
  synthesizing: boolean
  synthesisText: string
  finalReport: FinalReport | null
  error: string | null
  canCancel: boolean
  onCancel: () => void
  onReset: () => void
}

const s: Record<string, React.CSSProperties> = {
  container: {
    maxWidth: 860,
    margin: '0 auto',
    padding: '1.5rem',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '1.5rem',
    flexWrap: 'wrap',
    gap: '0.75rem',
  },
  topic: {
    fontSize: '1.2rem',
    fontWeight: 700,
    color: '#e2e8f0',
    flex: 1,
  },
  status: {
    color: '#94a3b8',
    fontSize: '0.85rem',
  },
  btn: {
    padding: '0.45rem 1rem',
    background: 'transparent',
    border: '1.5px solid #4b5563',
    borderRadius: 8,
    color: '#94a3b8',
    cursor: 'pointer',
    fontSize: '0.85rem',
  },
  cancelBtn: {
    padding: '0.45rem 1rem',
    background: 'transparent',
    border: '1.5px solid #ef4444',
    borderRadius: 8,
    color: '#f87171',
    cursor: 'pointer',
    fontSize: '0.85rem',
  },
  roundHeading: {
    fontWeight: 700,
    color: '#64748b',
    fontSize: '0.78rem',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.08em',
    margin: '1.5rem 0 0.75rem',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
    gap: '0.75rem',
  },
  synthesisBox: {
    marginTop: '1.5rem',
    padding: '1rem 1.25rem',
    background: '#16162a',
    border: '1px solid #3b3b5c',
    borderRadius: 10,
    color: '#c4b5fd',
    fontSize: '0.9rem',
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
  },
  synthesisLabel: {
    color: '#a78bfa',
    fontSize: '0.78rem',
    fontWeight: 700,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.08em',
    marginBottom: '0.5rem',
    animation: 'pulse 1.5s ease-in-out infinite',
  },
  error: {
    background: '#3b0a0a',
    border: '1px solid #ef4444',
    borderRadius: 10,
    padding: '1rem',
    color: '#fca5a5',
    marginTop: '1rem',
  },
}

export default function DebateArena({
  topic,
  responses,
  currentRound,
  totalRounds,
  synthesizing,
  synthesisText,
  finalReport,
  error,
  canCancel,
  onCancel,
  onReset,
}: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [responses, synthesisText, finalReport])

  const byRound = new Map<number, AgentResponse[]>()
  for (const r of responses) {
    const arr = byRound.get(r.round) ?? []
    arr.push(r)
    byRound.set(r.round, arr)
  }
  const rounds = Array.from(byRound.entries()).sort(([a], [b]) => a - b)

  const isComplete = finalReport !== null
  const statusText = isComplete
    ? 'Complete'
    : synthesizing
      ? 'Synthesizing...'
      : `Round ${currentRound} of ${totalRounds}`

  return (
    <div style={s.container}>
      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }`}</style>

      <div style={s.header}>
        <div style={s.topic}>{topic}</div>
        <span style={s.status}>{statusText}</span>
        {canCancel && (
          <button style={s.cancelBtn} onClick={onCancel}>Cancel</button>
        )}
        <button style={s.btn} onClick={onReset}>
          {isComplete ? 'New debate' : 'Back'}
        </button>
      </div>

      {rounds.map(([round, resps]) => (
        <div key={round}>
          <div style={s.roundHeading}>Round {round}</div>
          <div style={s.grid}>
            {resps.map((r) => (
              <AgentCard
                key={`${r.agent}-${r.round}`}
                agent={r.agent}
                content={r.content}
                round={r.round}
                isLatest={round === currentRound}
                error={r.error}
              />
            ))}
          </div>
        </div>
      ))}

      {synthesizing && synthesisText && (
        <div style={s.synthesisBox}>
          <div style={s.synthesisLabel}>Synthesizing...</div>
          {synthesisText}
        </div>
      )}

      {error && (
        <div style={s.error}>
          <strong>Error:</strong> {error}
        </div>
      )}

      {finalReport && <FinalReportComponent report={finalReport} />}

      <div ref={bottomRef} />
    </div>
  )
}

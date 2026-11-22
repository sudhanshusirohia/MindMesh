import { useState, useRef, useEffect, type CSSProperties } from 'react'
import ReactMarkdown from 'react-markdown'
import AgentCard from './AgentCard'
import FinalReportComponent from './FinalReport'
import type { DebateMessageData } from '../hooks/useChat'

interface Props {
  message: DebateMessageData
  onResume?: () => void
}

const s: Record<string, CSSProperties> = {
  wrapper: {
    maxWidth: 760,
    width: '100%',
    padding: '0.5rem 0',
  },
  box: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: '1rem 1.25rem',
  },
  streamingHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginBottom: '0.75rem',
    color: 'var(--accent-light)',
    fontWeight: 600,
    fontSize: '0.9rem',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: 'var(--accent-light)',
    animation: 'pulse 1.2s ease-in-out infinite',
    flexShrink: 0,
  },
  statusText: {
    color: 'var(--text-dim)',
    fontSize: '0.82rem',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: '0.6rem',
    marginTop: '0.75rem',
  },
  roundLabel: {
    fontWeight: 700,
    color: 'var(--text-dim)',
    fontSize: '0.74rem',
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
    marginBottom: '0.5rem',
    marginTop: '0.75rem',
  },
  completeHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginBottom: '0.75rem',
  },
  checkmark: {
    color: '#34d399',
    fontWeight: 700,
    fontSize: '1rem',
  },
  completeTitle: {
    color: 'var(--text-muted)',
    fontSize: '0.9rem',
    fontWeight: 600,
  },
  recLabel: {
    color: 'var(--text-dim)',
    fontSize: '0.74rem',
    marginBottom: '0.4rem',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
  },
  recommendation: {
    background: 'var(--bg-recommendation)',
    borderLeft: '3px solid #34d399',
    padding: '0.65rem 0.9rem',
    borderRadius: '0 8px 8px 0',
    color: 'var(--text-recommendation)',
    lineHeight: 1.6,
    fontSize: '0.9rem',
    marginBottom: '0.85rem',
  },
  toggleBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--accent)',
    cursor: 'pointer',
    fontSize: '0.82rem',
    padding: '0.25rem 0',
    fontWeight: 600,
    display: 'block',
  },
  errorBox: {
    background: 'var(--bg-error)',
    border: '1px solid var(--border-error)',
    borderRadius: 10,
    padding: '0.75rem 1rem',
    color: 'var(--text-error)',
    fontSize: '0.88rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '1rem',
    flexWrap: 'wrap' as const,
  },
  errorLeft: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '0.2rem',
  },
  resumeBtn: {
    background: 'var(--accent)',
    border: 'none',
    borderRadius: 7,
    padding: '0.4rem 0.9rem',
    color: '#fff',
    fontSize: '0.82rem',
    fontWeight: 700,
    cursor: 'pointer',
    flexShrink: 0,
    whiteSpace: 'nowrap' as const,
  },
  synthesizingRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginTop: '0.75rem',
    padding: '0.5rem 0.75rem',
    background: 'var(--bg-synthesis)',
    border: '1px solid var(--border-synthesis)',
    borderRadius: 8,
    color: 'var(--text-synthesis)',
    fontSize: '0.84rem',
  },
}

export default function DebateMessage({ message, onResume }: Props) {
  const [showDetails, setShowDetails] = useState(false)
  const detailsRef = useRef<HTMLDivElement>(null)

  // Scroll the details into view when expanded
  useEffect(() => {
    if (showDetails && detailsRef.current) {
      setTimeout(() => {
        detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }, 50)
    }
  }, [showDetails])

  if (message.status === 'error' || message.status === 'cancelled') {
    const isError = message.status === 'error'
    const completedRounds = message.responses.length > 0
      ? Math.max(...message.responses.map(r => r.round))
      : message.currentRound - 1
    const headline = isError ? 'Debate interrupted' : 'Debate cancelled'
    const detail = isError
      ? (message.error ?? 'Something went wrong')
      : `${completedRounds} of ${message.totalRounds} rounds completed`

    return (
      <div style={s.wrapper}>
        <div style={s.errorBox}>
          <div style={s.errorLeft}>
            <span style={{ fontWeight: 700 }}>
              {headline} &nbsp;·&nbsp; {completedRounds} of {message.totalRounds} rounds completed
            </span>
            {isError && message.error && (
              <span style={{ fontSize: '0.8rem', opacity: 0.8 }}>{detail}</span>
            )}
            {!isError && (
              <span style={{ fontSize: '0.8rem', opacity: 0.8 }}>Debate was cancelled</span>
            )}
          </div>
          {onResume && (
            <button style={s.resumeBtn} onClick={onResume}>
              Resume Debate
            </button>
          )}
        </div>
      </div>
    )
  }

  if (message.status === 'streaming') {
    const byRound = new Map<number, typeof message.responses>()
    for (const r of message.responses) {
      byRound.set(r.round, [...(byRound.get(r.round) ?? []), r])
    }
    const rounds = Array.from(byRound.entries()).sort(([a], [b]) => a - b)

    return (
      <div style={s.wrapper}>
        <div style={s.box}>
          <div style={s.streamingHeader}>
            <span style={s.dot} />
            MindMesh is debating...
            {!message.synthesizing && (
              <span style={s.statusText}>
                Round {message.currentRound} of {message.totalRounds}
              </span>
            )}
          </div>

          {rounds.map(([round, resps]) => (
            <div key={round}>
              <div style={s.roundLabel}>Round {round}</div>
              <div style={s.grid}>
                {resps.map(r => (
                  <AgentCard
                    key={`${r.agent}-${r.round}`}
                    agent={r.agent}
                    content={r.content}
                    round={r.round}
                    isLatest={round === message.currentRound}
                    error={r.error}
                  />
                ))}
              </div>
            </div>
          ))}

          {message.synthesizing && (
            <div style={s.synthesizingRow}>
              <span style={{ ...s.dot, background: 'var(--text-synthesis)' }} />
              Synthesizing final report...
            </div>
          )}
        </div>
      </div>
    )
  }

  // Complete state
  const report = message.finalReport
  return (
    <div style={s.wrapper}>
      <div style={s.box}>
        <div style={s.completeHeader}>
          <span style={s.checkmark}>✓</span>
          <span style={s.completeTitle}>
            MindMesh debate complete &nbsp;·&nbsp;
            {message.responses.length > 0
              ? Math.max(...message.responses.map(r => r.round))
              : message.totalRounds} rounds
          </span>
        </div>

        {report ? (
          <>
            <div style={s.recLabel}>Recommendation</div>
            <div style={s.recommendation}>
              <ReactMarkdown
                components={{
                  p: ({ children }) => <p style={{ margin: '0 0 0.4rem 0' }}>{children}</p>,
                  ul: ({ children }) => <ul style={{ paddingLeft: '1.2rem', margin: '0.2rem 0' }}>{children}</ul>,
                  ol: ({ children }) => <ol style={{ paddingLeft: '1.2rem', margin: '0.2rem 0' }}>{children}</ol>,
                  li: ({ children }) => <li style={{ marginBottom: '0.2rem' }}>{children}</li>,
                  strong: ({ children }) => <strong style={{ color: 'var(--text)' }}>{children}</strong>,
                  h3: ({ children }) => <h3 style={{ fontSize: '0.92rem', fontWeight: 700, margin: '0.4rem 0 0.2rem' }}>{children}</h3>,
                }}
              >
                {report.recommendation}
              </ReactMarkdown>
            </div>

            <button
              style={s.toggleBtn}
              onClick={() => setShowDetails(v => !v)}
            >
              {showDetails ? '▾ Hide details' : '▸ Show full report'}
            </button>

            {showDetails && (
              <div ref={detailsRef} style={{ marginTop: '0.5rem' }}>
                <FinalReportComponent report={report} />
              </div>
            )}
          </>
        ) : (
          <div style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
            Synthesis report unavailable.
          </div>
        )}
      </div>
    </div>
  )
}

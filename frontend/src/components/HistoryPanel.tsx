import React, { useEffect, useState } from 'react'
import { listDebates } from '../api/client'
import type { DebateHistoryItem } from '../api/client'

interface Props {
  onSelect: (debateId: string) => void
  onBack: () => void
}

const styles: Record<string, React.CSSProperties> = {
  wrapper: {
    maxWidth: 720,
    margin: '0 auto',
    padding: '2rem 1.5rem',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '1.5rem',
  },
  title: {
    fontSize: '1.6rem',
    fontWeight: 800,
    background: 'linear-gradient(135deg, #a78bfa, #60a5fa, #34d399)',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  },
  newBtn: {
    padding: '0.55rem 1.1rem',
    background: 'linear-gradient(135deg, #7c3aed, #2563eb)',
    border: 'none',
    borderRadius: 8,
    color: '#fff',
    fontWeight: 700,
    fontSize: '0.9rem',
    cursor: 'pointer',
  },
  empty: {
    color: '#64748b',
    textAlign: 'center',
    marginTop: '4rem',
    fontSize: '1rem',
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '1rem 1.25rem',
    background: '#1e1e2a',
    border: '1.5px solid #2d2d3d',
    borderRadius: 12,
    cursor: 'pointer',
    transition: 'border-color 0.15s',
  },
  rowLeft: {
    flex: 1,
    minWidth: 0,
  },
  topic: {
    color: '#e8e8f0',
    fontWeight: 600,
    fontSize: '0.95rem',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  meta: {
    color: '#64748b',
    fontSize: '0.8rem',
    marginTop: '0.2rem',
  },
  badge: {
    padding: '0.25rem 0.65rem',
    borderRadius: 99,
    fontSize: '0.75rem',
    fontWeight: 600,
    flexShrink: 0,
    marginLeft: '1rem',
  },
}

function statusBadge(status: string): React.CSSProperties {
  const colors: Record<string, { background: string; color: string }> = {
    complete: { background: '#14532d', color: '#4ade80' },
    running: { background: '#1e3a5f', color: '#60a5fa' },
    error: { background: '#450a0a', color: '#f87171' },
    pending: { background: '#2d2d3d', color: '#94a3b8' },
  }
  return { ...styles.badge, ...(colors[status] ?? colors.pending) }
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export default function HistoryPanel({ onSelect, onBack }: Props) {
  const [items, setItems] = useState<DebateHistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listDebates()
      .then(setItems)
      .catch(e => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div style={styles.wrapper}>
      <div style={styles.header}>
        <span style={styles.title}>Debate History</span>
        <button style={styles.newBtn} onClick={onBack}>+ New Debate</button>
      </div>

      {loading && <p style={styles.empty}>Loading…</p>}
      {error && <p style={{ ...styles.empty, color: '#f87171' }}>{error}</p>}
      {!loading && !error && items.length === 0 && (
        <p style={styles.empty}>No debates yet. Start one!</p>
      )}

      {!loading && !error && items.length > 0 && (
        <div style={styles.list}>
          {items.map(item => (
            <div
              key={item.debate_id}
              style={styles.row}
              onClick={() => onSelect(item.debate_id)}
              onMouseEnter={e => (e.currentTarget.style.borderColor = '#6366f1')}
              onMouseLeave={e => (e.currentTarget.style.borderColor = '#2d2d3d')}
            >
              <div style={styles.rowLeft}>
                <div style={styles.topic}>{item.topic}</div>
                <div style={styles.meta}>
                  {formatDate(item.created_at)} · {item.rounds_completed} round{item.rounds_completed !== 1 ? 's' : ''}
                </div>
              </div>
              <span style={statusBadge(item.status)}>{item.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

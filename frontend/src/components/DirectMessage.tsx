import { type CSSProperties } from 'react'
import ReactMarkdown from 'react-markdown'
import type { DirectMessageData } from '../hooks/useChat'

interface Props {
  message: DirectMessageData
}

const s: Record<string, CSSProperties> = {
  card: {
    maxWidth: 720,
    width: '100%',
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: '1rem 1.25rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.6rem',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  badge: {
    fontSize: '0.7rem',
    fontWeight: 700,
    letterSpacing: '0.06em',
    color: 'var(--text-dim)',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: 4,
    padding: '0.1rem 0.4rem',
    textTransform: 'uppercase',
  },
  streaming: {
    display: 'inline-block',
    width: 6,
    height: 6,
    borderRadius: '50%',
    background: '#7c3aed',
    animation: 'pulse 1s infinite',
    marginLeft: 4,
  },
  content: {
    color: 'var(--text)',
    fontSize: '0.93rem',
    lineHeight: 1.65,
  },
  error: {
    color: '#f87171',
    fontSize: '0.9rem',
  },
}

export default function DirectMessage({ message }: Props) {
  const isStreaming = message.status === 'streaming'

  return (
    <div style={s.card}>
      <div style={s.header}>
        <span style={s.badge}>Direct Answer</span>
        {isStreaming && <span style={s.streaming} />}
      </div>

      {message.error ? (
        <div style={s.error}>{message.error}</div>
      ) : message.text ? (
        <div style={s.content}>
          <ReactMarkdown>{message.text}</ReactMarkdown>
        </div>
      ) : (
        <div style={{ color: 'var(--text-dim)', fontSize: '0.88rem' }}>Answering…</div>
      )}
    </div>
  )
}

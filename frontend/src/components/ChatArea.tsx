import { useEffect, useRef, type CSSProperties } from 'react'
import DebateMessage from './DebateMessage'
import type { ChatMessage } from '../hooks/useChat'

interface Props {
  messages: ChatMessage[]
  currentSessionId: string | null
}

const s: Record<string, CSSProperties> = {
  container: {
    flex: 1,
    overflowY: 'auto',
    padding: '1.25rem 1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
    background: 'var(--bg)',
  },
  centerWrap: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.6rem',
  },
  emptyTitle: {
    fontSize: '1.6rem',
    fontWeight: 800,
    color: 'var(--accent)',
    letterSpacing: '-0.02em',
  },
  emptyHint: {
    fontSize: '0.9rem',
    color: 'var(--text-muted)',
    textAlign: 'center',
    maxWidth: 360,
    lineHeight: 1.6,
  },
  userBubbleRow: {
    display: 'flex',
    justifyContent: 'flex-end',
    padding: '0.3rem 0',
  },
  userBubble: {
    maxWidth: 560,
    background: 'var(--bg-user-bubble)',
    border: '1px solid var(--border-user-bubble)',
    borderRadius: '16px 16px 4px 16px',
    padding: '0.65rem 1rem',
    color: 'var(--text)',
    fontSize: '0.95rem',
    lineHeight: 1.5,
    wordBreak: 'break-word',
  },
  debateRow: {
    display: 'flex',
    justifyContent: 'flex-start',
    padding: '0.3rem 0',
  },
}

export default function ChatArea({ messages, currentSessionId }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  if (!currentSessionId && messages.length === 0) {
    return (
      <div style={{ ...s.container, justifyContent: 'center', alignItems: 'center' }}>
        <div style={s.centerWrap}>
          <div style={s.emptyTitle}>MindMesh</div>
          <div style={s.emptyHint}>
            Start a new debate by typing a topic below, or click "+ New Chat" in the sidebar.
          </div>
        </div>
      </div>
    )
  }

  if (messages.length === 0) {
    return (
      <div style={{ ...s.container, justifyContent: 'center', alignItems: 'center' }}>
        <div style={s.centerWrap}>
          <div style={s.emptyHint}>Type a topic below to start debating.</div>
        </div>
      </div>
    )
  }

  return (
    <div style={s.container}>
      {messages.map(msg => {
        if (msg.type === 'user') {
          return (
            <div key={msg.id} style={s.userBubbleRow}>
              <div style={s.userBubble}>{msg.topic}</div>
            </div>
          )
        }
        return (
          <div key={msg.id || `debate-${msg.topic}`} style={s.debateRow}>
            <DebateMessage message={msg} />
          </div>
        )
      })}
      <div ref={bottomRef} />
    </div>
  )
}

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import DebateMessage from './DebateMessage'
import DirectMessage from './DirectMessage'
import type { ChatMessage } from '../hooks/useChat'

interface Props {
  messages: ChatMessage[]
  currentSessionId: string | null
  onResumeDebate?: (debateId: string) => void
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
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  attachmentRow: {
    display: 'flex',
    gap: '0.5rem',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  attachImage: {
    maxWidth: 320,
    maxHeight: 300,
    width: 'auto',
    height: 'auto',
    objectFit: 'contain',
    borderRadius: 8,
    border: '1px solid var(--border)',
    cursor: 'pointer',
    display: 'block',
  },
  attachFileChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem',
    fontSize: '0.76rem',
    color: 'var(--text-muted)',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: 6,
    padding: '0.2rem 0.45rem',
  },
  responseRow: {
    display: 'flex',
    justifyContent: 'flex-start',
    padding: '0.3rem 0',
  },
  routingCard: {
    maxWidth: 320,
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: '0.75rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    color: 'var(--text-dim)',
    fontSize: '0.88rem',
  },
  routingDot: {
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: '#7c3aed',
    flexShrink: 0,
    animation: 'pulse 1s infinite',
  },
}

export default function ChatArea({ messages, currentSessionId, onResumeDebate }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const [lightbox, setLightbox] = useState<string | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  if (!currentSessionId && messages.length === 0) {
    return (
      <div style={{ ...s.container, justifyContent: 'center', alignItems: 'center' }}>
        <div style={s.centerWrap}>
          <div style={s.emptyTitle}>MindMesh</div>
          <div style={s.emptyHint}>
            Ask a question or type a topic to debate. MindMesh will figure out the best way to answer.
          </div>
        </div>
      </div>
    )
  }

  if (messages.length === 0) {
    return (
      <div style={{ ...s.container, justifyContent: 'center', alignItems: 'center' }}>
        <div style={s.centerWrap}>
          <div style={s.emptyHint}>Ask anything or type a topic to start a debate.</div>
        </div>
      </div>
    )
  }

  return (
    <div style={s.container}>
      {messages.map(msg => {
        if (msg.type === 'user') {
          const hasAttachments = msg.attachments && msg.attachments.length > 0
          return (
            <div key={msg.id} style={s.userBubbleRow}>
              <div style={s.userBubble}>
                {msg.topic}
                {hasAttachments && (
                  <div style={s.attachmentRow}>
                    {msg.attachments!.map((a, i) =>
                      a.kind === 'image' ? (
                        <img
                          key={i}
                          src={a.dataUrl}
                          style={s.attachImage}
                          alt={a.name}
                          title={`${a.name} — click to enlarge`}
                          onClick={() => setLightbox(a.dataUrl)}
                        />
                      ) : (
                        <span key={i} style={s.attachFileChip}>📄 {a.name}</span>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        }

        if (msg.type === 'routing') {
          return (
            <div key={msg.id || `routing-${msg.topic}`} style={s.responseRow}>
              <div style={s.routingCard}>
                <span style={s.routingDot} />
                {msg.error
                  ? <span style={{ color: '#f87171' }}>{msg.error}</span>
                  : 'Figuring out how to answer…'
                }
              </div>
            </div>
          )
        }

        if (msg.type === 'direct') {
          return (
            <div key={msg.id} style={s.responseRow}>
              <DirectMessage message={msg} />
            </div>
          )
        }

        return (
          <div key={msg.id || `debate-${msg.topic}`} style={s.responseRow}>
            <DebateMessage
              message={msg}
              onResume={onResumeDebate ? () => onResumeDebate(msg.id) : undefined}
            />
          </div>
        )
      })}
      <div ref={bottomRef} />

      {lightbox && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.85)',
            zIndex: 300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'zoom-out',
          }}
          onClick={() => setLightbox(null)}
        >
          <img
            src={lightbox}
            style={{ maxWidth: '90vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: 8 }}
            alt="Full size"
          />
        </div>
      )}
    </div>
  )
}

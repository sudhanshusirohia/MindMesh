import { type CSSProperties, useRef, useState } from 'react'
import type { ChatSession } from '../api/client'
import type { ThemeMode } from '../hooks/useTheme'

interface Props {
  sessions: ChatSession[]
  currentSessionId: string | null
  onNew: () => void
  onSelect: (sessionId: string) => void
  onDelete: (sessionId: string) => void
  onRename: (sessionId: string, title: string) => void
  theme: ThemeMode
  onToggleTheme: () => void
  onOpenMemory: () => void
  newMemoryCount?: number
}

function relativeDate(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return date.toLocaleDateString('en-US', { weekday: 'long' })
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const s: Record<string, CSSProperties> = {
  sidebar: {
    width: 240,
    minWidth: 240,
    background: 'var(--bg-sidebar)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    overflow: 'hidden',
  },
  header: {
    padding: '1rem',
    borderBottom: '1px solid var(--border)',
    flexShrink: 0,
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '0.75rem',
  },
  appTitle: {
    fontSize: '1rem',
    fontWeight: 800,
    color: 'var(--accent-light)',
    letterSpacing: '-0.01em',
  },
  themeBtn: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    fontSize: '1rem',
    padding: '0.1rem 0.3rem',
    borderRadius: 6,
    color: 'var(--text-muted)',
    lineHeight: 1,
  },
  newBtn: {
    width: '100%',
    padding: '0.6rem 0.9rem',
    background: 'var(--bg-new-btn)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    color: 'var(--text)',
    cursor: 'pointer',
    fontSize: '0.88rem',
    fontWeight: 600,
    textAlign: 'left',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    transition: 'background 0.15s',
  },
  list: {
    flex: 1,
    overflowY: 'auto',
    padding: '0.5rem 0',
  },
  item: {
    padding: '0.6rem 0.75rem 0.6rem 1rem',
    cursor: 'pointer',
    borderRadius: 6,
    margin: '0 0.4rem',
    transition: 'background 0.15s',
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '0.25rem',
  },
  itemContent: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: '0.85rem',
    color: 'var(--text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    marginBottom: '0.15rem',
  },
  itemDate: {
    fontSize: '0.72rem',
    color: 'var(--text-dim)',
  },
  menuBtn: {
    flexShrink: 0,
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--text-dim)',
    fontSize: '1rem',
    padding: '0.1rem 0.25rem',
    borderRadius: 4,
    lineHeight: 1,
    display: 'flex',
    alignItems: 'center',
  },
  confirmRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.4rem',
    width: '100%',
  },
  confirmLabel: {
    fontSize: '0.8rem',
    color: 'var(--text)',
    flex: 1,
    whiteSpace: 'nowrap',
  },
  confirmCancel: {
    background: 'none',
    border: '1px solid var(--border)',
    borderRadius: 5,
    color: 'var(--text-muted)',
    fontSize: '0.74rem',
    padding: '0.2rem 0.5rem',
    cursor: 'pointer',
    flexShrink: 0,
  },
  renameInput: {
    flex: 1,
    minWidth: 0,
    background: 'var(--bg)',
    border: '1px solid var(--accent-light)',
    borderRadius: 4,
    color: 'var(--text)',
    fontSize: '0.85rem',
    padding: '0.1rem 0.3rem',
    outline: 'none',
  },
  confirmDelete: {
    background: '#ef4444',
    border: 'none',
    borderRadius: 5,
    color: '#fff',
    fontSize: '0.74rem',
    fontWeight: 600,
    padding: '0.2rem 0.5rem',
    cursor: 'pointer',
    flexShrink: 0,
  },
  empty: {
    padding: '1rem',
    color: 'var(--text-dim)',
    fontSize: '0.82rem',
    textAlign: 'center',
  },
}

export default function Sidebar({ sessions, currentSessionId, onNew, onSelect, onDelete, onRename, theme, onToggleTheme, onOpenMemory, newMemoryCount = 0 }: Props) {
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const handleDelete = (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation()
    onDelete(sessionId)
    setConfirmingId(null)
    setHoveredId(null)
  }

  const startEdit = (e: React.MouseEvent, session: ChatSession) => {
    e.stopPropagation()
    setEditingId(session.session_id)
    setEditValue(session.title)
    setConfirmingId(null)
    setTimeout(() => { inputRef.current?.select() }, 0)
  }

  const commitEdit = (sessionId: string) => {
    const trimmed = editValue.trim()
    if (trimmed && trimmed !== sessions.find(s => s.session_id === sessionId)?.title) {
      onRename(sessionId, trimmed)
    }
    setEditingId(null)
  }

  const handleEditKeyDown = (e: React.KeyboardEvent, sessionId: string) => {
    if (e.key === 'Enter') { e.preventDefault(); commitEdit(sessionId) }
    if (e.key === 'Escape') { setEditingId(null) }
  }

  return (
    <div style={s.sidebar}>
      <div style={s.header}>
        <div style={s.titleRow}>
          <div style={s.appTitle}>MindMesh</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.1rem' }}>
            <button
              style={{ ...s.themeBtn, position: 'relative' }}
              onClick={onOpenMemory}
              title="Memory"
            >
              🧠
              {newMemoryCount > 0 && (
                <span style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  background: 'var(--accent-light)',
                  color: '#fff',
                  fontSize: '0.6rem',
                  fontWeight: 700,
                  borderRadius: '50%',
                  width: 14,
                  height: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  lineHeight: 1,
                }}>
                  {newMemoryCount}
                </span>
              )}
            </button>
            <button
              style={s.themeBtn}
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
          </div>
        </div>
        <button className="new-chat-btn" style={s.newBtn} onClick={onNew}>
          <span style={{ fontSize: '1rem' }}>+</span> New Chat
        </button>
      </div>

      <div style={s.list}>
        {sessions.map(session => {
          const isActive = session.session_id === currentSessionId
          const isHovered = hoveredId === session.session_id
          const isConfirming = confirmingId === session.session_id

          const isEditing = editingId === session.session_id

          return (
            <div
              key={session.session_id}
              className={`sidebar-item${isActive ? ' active' : ''}`}
              style={s.item}
              onClick={() => !isConfirming && !isEditing && onSelect(session.session_id)}
              onMouseEnter={() => setHoveredId(session.session_id)}
              onMouseLeave={() => {
                setHoveredId(null)
                if (confirmingId === session.session_id) setConfirmingId(null)
              }}
            >
              {isConfirming ? (
                <div style={s.confirmRow}>
                  <span style={s.confirmLabel}>Delete chat?</span>
                  <button
                    style={s.confirmCancel}
                    onClick={e => { e.stopPropagation(); setConfirmingId(null) }}
                  >
                    Cancel
                  </button>
                  <button
                    style={s.confirmDelete}
                    onClick={e => handleDelete(e, session.session_id)}
                  >
                    Delete
                  </button>
                </div>
              ) : isEditing ? (
                <input
                  ref={inputRef}
                  style={s.renameInput}
                  value={editValue}
                  onChange={e => setEditValue(e.target.value)}
                  onBlur={() => commitEdit(session.session_id)}
                  onKeyDown={e => handleEditKeyDown(e, session.session_id)}
                  onClick={e => e.stopPropagation()}
                  maxLength={50}
                />
              ) : (
                <>
                  <div style={s.itemContent}>
                    <div style={s.itemTitle}>{session.title}</div>
                    <div style={s.itemDate}>{relativeDate(session.updated_at)}</div>
                  </div>
                  {(isHovered || isActive) && (
                    <>
                      <button
                        style={s.menuBtn}
                        title="Rename chat"
                        onClick={e => startEdit(e, session)}
                      >
                        ✏️
                      </button>
                      <button
                        style={s.menuBtn}
                        title="Delete chat"
                        onClick={e => { e.stopPropagation(); setConfirmingId(session.session_id) }}
                      >
                        🗑
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )
        })}
        {sessions.length === 0 && (
          <div style={s.empty}>No chats yet</div>
        )}
      </div>
    </div>
  )
}

import { type CSSProperties, useEffect, useRef, useState } from 'react'
import type { Memory } from '../api/client'

interface Props {
  memories: Memory[]
  memoryEnabled: boolean
  onToggle: () => void
  onAdd: (content: string) => Promise<void>
  onEdit: (id: string, content: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onClearAll: () => Promise<void>
  onClose: () => void
  onOpen: () => void  // called when panel mounts to reset new count
}

const s: Record<string, CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 100,
    pointerEvents: 'none',
  },
  backdrop: {
    position: 'absolute',
    inset: 0,
    background: 'rgba(0,0,0,0.25)',
    pointerEvents: 'all',
  },
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 320,
    background: 'var(--bg-sidebar)',
    borderLeft: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    pointerEvents: 'all',
    boxShadow: '-4px 0 20px rgba(0,0,0,0.15)',
  },
  panelHeader: {
    padding: '1rem',
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '0.5rem',
    flexShrink: 0,
  },
  headerLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  title: {
    fontWeight: 700,
    fontSize: '0.95rem',
    color: 'var(--text)',
  },
  toggleWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.4rem',
    marginLeft: 'auto',
  },
  toggleLabel: {
    fontSize: '0.78rem',
    color: 'var(--text-muted)',
  },
  toggle: {
    appearance: 'none' as const,
    WebkitAppearance: 'none' as const,
    width: 36,
    height: 20,
    borderRadius: 10,
    cursor: 'pointer',
    flexShrink: 0,
    position: 'relative',
    border: 'none',
    outline: 'none',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--text-muted)',
    fontSize: '1.1rem',
    lineHeight: 1,
    padding: '0.1rem 0.3rem',
    borderRadius: 4,
  },
  addRow: {
    padding: '0.75rem 1rem',
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    gap: '0.5rem',
    flexShrink: 0,
  },
  addInput: {
    flex: 1,
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 6,
    color: 'var(--text)',
    fontSize: '0.83rem',
    padding: '0.4rem 0.6rem',
    outline: 'none',
  },
  addBtn: {
    background: 'var(--accent-light)',
    border: 'none',
    borderRadius: 6,
    color: '#fff',
    cursor: 'pointer',
    fontSize: '0.83rem',
    fontWeight: 600,
    padding: '0.4rem 0.75rem',
    flexShrink: 0,
  },
  list: {
    flex: 1,
    overflowY: 'auto',
    padding: '0.5rem 0',
  },
  memItem: {
    padding: '0.6rem 1rem',
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.3rem',
  },
  memText: {
    fontSize: '0.83rem',
    color: 'var(--text)',
    lineHeight: 1.4,
  },
  memActions: {
    display: 'flex',
    gap: '0.4rem',
    marginTop: '0.1rem',
  },
  actionBtn: {
    background: 'none',
    border: '1px solid var(--border)',
    borderRadius: 4,
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: '0.72rem',
    padding: '0.1rem 0.4rem',
  },
  editInput: {
    width: '100%',
    background: 'var(--bg)',
    border: '1px solid var(--accent-light)',
    borderRadius: 4,
    color: 'var(--text)',
    fontSize: '0.83rem',
    padding: '0.3rem 0.5rem',
    outline: 'none',
    resize: 'vertical' as const,
  },
  editActions: {
    display: 'flex',
    gap: '0.4rem',
  },
  saveBtn: {
    background: 'var(--accent-light)',
    border: 'none',
    borderRadius: 4,
    color: '#fff',
    cursor: 'pointer',
    fontSize: '0.72rem',
    fontWeight: 600,
    padding: '0.2rem 0.5rem',
  },
  cancelBtn: {
    background: 'none',
    border: '1px solid var(--border)',
    borderRadius: 4,
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: '0.72rem',
    padding: '0.2rem 0.5rem',
  },
  empty: {
    padding: '1.5rem 1rem',
    color: 'var(--text-dim)',
    fontSize: '0.82rem',
    textAlign: 'center',
    lineHeight: 1.5,
  },
  footer: {
    padding: '0.75rem 1rem',
    borderTop: '1px solid var(--border)',
    flexShrink: 0,
  },
  clearBtn: {
    width: '100%',
    background: 'none',
    border: '1px solid #ef4444',
    borderRadius: 6,
    color: '#ef4444',
    cursor: 'pointer',
    fontSize: '0.83rem',
    padding: '0.5rem',
  },
}

export default function MemoryPanel({ memories, memoryEnabled, onToggle, onAdd, onEdit, onDelete, onClearAll, onClose, onOpen }: Props) {
  const [addValue, setAddValue] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const addInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    onOpen()
    addInputRef.current?.focus()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleAdd = async () => {
    const v = addValue.trim()
    if (!v) return
    await onAdd(v)
    setAddValue('')
  }

  const handleAddKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); handleAdd() }
  }

  const startEdit = (mem: Memory) => {
    setEditingId(mem.id)
    setEditValue(mem.content)
  }

  const commitEdit = async (id: string) => {
    const v = editValue.trim()
    if (v) await onEdit(id, v)
    setEditingId(null)
  }

  const handleClearAll = async () => {
    if (!confirmClear) { setConfirmClear(true); return }
    await onClearAll()
    setConfirmClear(false)
  }

  return (
    <div style={s.overlay}>
      <div style={s.backdrop} onClick={onClose} />
      <div style={s.panel}>
        <div style={s.panelHeader}>
          <div style={s.headerLeft}>
            <span style={{ fontSize: '1.1rem' }}>🧠</span>
            <span style={s.title}>Memory</span>
          </div>
          <div style={s.toggleWrap}>
            <span style={s.toggleLabel}>{memoryEnabled ? 'On' : 'Off'}</span>
            <button
              role="switch"
              aria-checked={memoryEnabled}
              style={{
                ...s.toggle,
                background: memoryEnabled ? 'var(--accent-light)' : 'var(--border)',
              }}
              onClick={onToggle}
              title={memoryEnabled ? 'Disable memory' : 'Enable memory'}
            />
          </div>
          <button style={s.closeBtn} onClick={onClose} title="Close">✕</button>
        </div>

        <div style={s.addRow}>
          <input
            ref={addInputRef}
            style={s.addInput}
            placeholder="Add a memory..."
            value={addValue}
            onChange={e => setAddValue(e.target.value)}
            onKeyDown={handleAddKeyDown}
            maxLength={500}
          />
          <button style={s.addBtn} onClick={handleAdd}>Add</button>
        </div>

        <div style={s.list}>
          {memories.length === 0 ? (
            <div style={s.empty}>
              No memories yet.<br />
              MindMesh will remember facts about you as you chat.
            </div>
          ) : (
            memories.map(mem => (
              <div key={mem.id} style={s.memItem}>
                {editingId === mem.id ? (
                  <>
                    <textarea
                      style={s.editInput}
                      value={editValue}
                      onChange={e => setEditValue(e.target.value)}
                      rows={2}
                      maxLength={500}
                      autoFocus
                    />
                    <div style={s.editActions}>
                      <button style={s.saveBtn} onClick={() => commitEdit(mem.id)}>Save</button>
                      <button style={s.cancelBtn} onClick={() => setEditingId(null)}>Cancel</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={s.memText}>{mem.content}</div>
                    <div style={s.memActions}>
                      <button style={s.actionBtn} onClick={() => startEdit(mem)}>Edit</button>
                      <button style={{ ...s.actionBtn, borderColor: '#ef4444', color: '#ef4444' }} onClick={() => onDelete(mem.id)}>Delete</button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        {memories.length > 0 && (
          <div style={s.footer}>
            <button style={s.clearBtn} onClick={handleClearAll}>
              {confirmClear ? 'Confirm — clear all memories?' : 'Clear all memories'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

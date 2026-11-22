import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Sidebar from './components/Sidebar'
import ChatArea from './components/ChatArea'
import ChatInput from './components/ChatInput'
import MemoryPanel from './components/MemoryPanel'
import { useChat } from './hooks/useChat'
import { useTheme } from './hooks/useTheme'
import { useMemory } from './hooks/useMemory'

const s: Record<string, CSSProperties> = {
  root: {
    display: 'flex',
    height: '100vh',
    overflow: 'hidden',
    background: 'var(--bg)',
    color: 'var(--text)',
    fontFamily: 'system-ui, -apple-system, sans-serif',
  },
  main: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    background: 'var(--bg)',
  },
  toast: {
    position: 'fixed',
    bottom: 80,
    left: '50%',
    transform: 'translateX(-50%)',
    background: 'var(--accent-light)',
    color: '#fff',
    padding: '0.5rem 1rem',
    borderRadius: 20,
    fontSize: '0.85rem',
    fontWeight: 600,
    boxShadow: '0 2px 12px rgba(0,0,0,0.2)',
    zIndex: 200,
    pointerEvents: 'none',
    whiteSpace: 'nowrap',
  },
}

export default function App() {
  const chat = useChat()
  const { theme, toggle } = useTheme()
  const memory = useMemory()

  const [memoryPanelOpen, setMemoryPanelOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const wasDebatingRef = useRef(false)

  useEffect(() => {
    chat.refreshSessions()
    memory.loadMemories().then(mems => {
      memory.snapshotCount(mems.length)
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Detect when debating transitions from true → false to trigger memory check
  useEffect(() => {
    if (wasDebatingRef.current && !chat.isDebating) {
      // Wait 3s for the background extraction to complete
      const timer = setTimeout(async () => {
        const count = await memory.checkNewMemories()
        if (count > 0) {
          showToast(`🧠 Remembered ${count} new thing${count > 1 ? 's' : ''}`)
        }
      }, 3000)
      return () => clearTimeout(timer)
    }
    wasDebatingRef.current = chat.isDebating
  }, [chat.isDebating]) // eslint-disable-line react-hooks/exhaustive-deps

  const showToast = (msg: string) => {
    setToast(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(null), 3000)
  }

  const handleOpenMemory = () => {
    setMemoryPanelOpen(true)
  }

  const handleCloseMemory = () => {
    setMemoryPanelOpen(false)
  }

  const handlePanelOpen = () => {
    memory.resetNewCount()
  }

  return (
    <div style={s.root}>
      <Sidebar
        sessions={chat.sessions}
        currentSessionId={chat.currentSessionId}
        onNew={chat.newSession}
        onSelect={chat.selectSession}
        onDelete={chat.deleteSession}
        onRename={chat.renameSession}
        theme={theme}
        onToggleTheme={toggle}
        onOpenMemory={handleOpenMemory}
        newMemoryCount={memory.newMemoryCount}
      />
      <div style={s.main}>
        <ChatArea
          messages={chat.messages}
          currentSessionId={chat.currentSessionId}
          onResumeDebate={chat.resumeDebate}
        />
        <ChatInput
          onSubmit={chat.sendTopic}
          onCancel={chat.cancel}
          disabled={chat.isDebating}
          isDebating={chat.isDebating}
        />
      </div>

      {memoryPanelOpen && (
        <MemoryPanel
          memories={memory.memories}
          memoryEnabled={memory.memoryEnabled}
          onToggle={memory.toggleMemory}
          onAdd={memory.addMemory}
          onEdit={memory.editMemory}
          onDelete={memory.removeMemory}
          onClearAll={memory.clearAllMemories}
          onClose={handleCloseMemory}
          onOpen={handlePanelOpen}
        />
      )}

      {toast && <div style={s.toast}>{toast}</div>}
    </div>
  )
}

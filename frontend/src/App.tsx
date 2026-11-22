import { useEffect, type CSSProperties } from 'react'
import Sidebar from './components/Sidebar'
import ChatArea from './components/ChatArea'
import ChatInput from './components/ChatInput'
import { useChat } from './hooks/useChat'
import { useTheme } from './hooks/useTheme'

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
}

export default function App() {
  const chat = useChat()
  const { theme, toggle } = useTheme()

  useEffect(() => {
    chat.refreshSessions()
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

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
      />
      <div style={s.main}>
        <ChatArea
          messages={chat.messages}
          currentSessionId={chat.currentSessionId}
        />
        <ChatInput
          onSubmit={chat.sendTopic}
          onCancel={chat.cancel}
          disabled={chat.isDebating}
          isDebating={chat.isDebating}
        />
      </div>
    </div>
  )
}

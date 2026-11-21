import TopicForm from './components/TopicForm'
import DebateArena from './components/DebateArena'
import HistoryPanel from './components/HistoryPanel'
import { useDebate } from './hooks/useDebate'

export default function App() {
  const debate = useDebate()

  if (debate.phase === 'history') {
    return <HistoryPanel onSelect={debate.viewDebate} onBack={debate.reset} />
  }

  if (debate.phase === 'idle' || debate.phase === 'starting') {
    return (
      <TopicForm
        onSubmit={debate.start}
        loading={debate.phase === 'starting'}
        onHistory={debate.openHistory}
      />
    )
  }

  return (
    <DebateArena
      topic={debate.topic}
      responses={debate.responses}
      currentRound={debate.currentRound}
      totalRounds={debate.totalRounds}
      synthesizing={debate.synthesizing}
      synthesisText={debate.synthesisText}
      finalReport={debate.finalReport}
      error={debate.error}
      canCancel={debate.phase === 'debating'}
      onCancel={debate.cancel}
      onReset={debate.phase === 'viewing' ? debate.openHistory : debate.reset}
    />
  )
}

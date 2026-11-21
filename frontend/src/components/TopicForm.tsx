import React, { useState } from 'react'

interface Props {
  onSubmit: (topic: string, rounds: number) => void
  loading: boolean
  onHistory: () => void
}

const styles: Record<string, React.CSSProperties> = {
  wrapper: {
    maxWidth: 640,
    margin: '0 auto',
    padding: '3rem 1.5rem',
    textAlign: 'center',
  },
  logo: {
    fontSize: '2.8rem',
    fontWeight: 800,
    background: 'linear-gradient(135deg, #a78bfa, #60a5fa, #34d399)',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    marginBottom: '0.4rem',
  },
  tagline: {
    color: '#94a3b8',
    marginBottom: '2.5rem',
    fontSize: '1rem',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  textarea: {
    width: '100%',
    minHeight: 100,
    padding: '0.875rem 1rem',
    background: '#1e1e2a',
    border: '1.5px solid #2d2d3d',
    borderRadius: 12,
    color: '#e8e8f0',
    fontSize: '1rem',
    resize: 'vertical',
    outline: 'none',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
  },
  label: {
    color: '#94a3b8',
    fontSize: '0.9rem',
    whiteSpace: 'nowrap',
  },
  select: {
    padding: '0.5rem 0.75rem',
    background: '#1e1e2a',
    border: '1.5px solid #2d2d3d',
    borderRadius: 8,
    color: '#e8e8f0',
    fontSize: '0.95rem',
    outline: 'none',
    cursor: 'pointer',
  },
  button: {
    flex: 1,
    padding: '0.75rem',
    background: 'linear-gradient(135deg, #7c3aed, #2563eb)',
    border: 'none',
    borderRadius: 10,
    color: '#fff',
    fontWeight: 700,
    fontSize: '1rem',
    cursor: 'pointer',
    transition: 'opacity 0.15s',
  },
  historyBtn: {
    padding: '0.75rem 1.1rem',
    background: 'transparent',
    border: '1.5px solid #2d2d3d',
    borderRadius: 10,
    color: '#94a3b8',
    fontWeight: 600,
    fontSize: '1rem',
    cursor: 'pointer',
    transition: 'border-color 0.15s',
    whiteSpace: 'nowrap' as const,
  },
}

export default function TopicForm({ onSubmit, loading, onHistory }: Props) {
  const [topic, setTopic] = useState('')
  const [rounds, setRounds] = useState(3)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (topic.trim().length < 3) return
    onSubmit(topic.trim(), rounds)
  }

  return (
    <div style={styles.wrapper}>
      <div style={styles.logo}>MindMesh</div>
      <p style={styles.tagline}>Claude · ChatGPT · Gemini debate your topic in real-time</p>

      <form style={styles.form} onSubmit={handleSubmit}>
        <textarea
          style={styles.textarea}
          placeholder="Enter a debate topic... e.g. 'Should AI systems have legal rights?'"
          value={topic}
          onChange={e => setTopic(e.target.value)}
          disabled={loading}
        />
        <div style={styles.row}>
          <label style={styles.label}>Rounds:</label>
          <select
            style={styles.select}
            value={rounds}
            onChange={e => setRounds(Number(e.target.value))}
            disabled={loading}
          >
            {[1, 2, 3, 4, 5].map(n => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <button
            type="submit"
            style={{ ...styles.button, opacity: loading || topic.trim().length < 3 ? 0.5 : 1 }}
            disabled={loading || topic.trim().length < 3}
          >
            {loading ? 'Starting...' : 'Start Debate'}
          </button>
          <button
            type="button"
            style={styles.historyBtn}
            onClick={onHistory}
            disabled={loading}
          >
            History
          </button>
        </div>
      </form>
    </div>
  )
}

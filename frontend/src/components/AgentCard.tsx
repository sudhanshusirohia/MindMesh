type Agent = 'claude' | 'chatgpt' | 'gemini'

interface Props {
  agent: Agent
  content: string
  round: number
  isLatest?: boolean
  error?: boolean
}

const AGENT_META: Record<Agent, { label: string; color: string; avatar: string }> = {
  claude:  { label: 'Claude',  color: '#a78bfa', avatar: '🟣' },
  chatgpt: { label: 'ChatGPT', color: '#34d399', avatar: '🟢' },
  gemini:  { label: 'Gemini',  color: '#60a5fa', avatar: '🔵' },
}

export default function AgentCard({ agent, content, round, isLatest, error }: Props) {
  const meta = AGENT_META[agent]
  const borderColor = error
    ? 'var(--border-error)'
    : isLatest
      ? meta.color
      : 'var(--border-agent-card)'

  return (
    <div
      style={{
        background: error ? 'var(--bg-error)' : 'var(--bg-agent-card)',
        border: `1.5px solid ${borderColor}`,
        borderRadius: 12,
        padding: '1rem 1.25rem',
        transition: 'border-color 0.3s',
        opacity: error ? 0.85 : 1,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
        <span style={{ fontSize: '1.1rem' }}>{meta.avatar}</span>
        <span style={{ fontWeight: 700, color: error ? 'var(--text-error-label)' : meta.color }}>
          {meta.label}
        </span>
        {error && (
          <span style={{
            fontSize: '0.7rem',
            fontWeight: 700,
            background: 'var(--badge-error-bg)',
            color: 'var(--badge-error-text)',
            padding: '0.1rem 0.45rem',
            borderRadius: 99,
            marginLeft: '0.25rem',
          }}>
            failed
          </span>
        )}
        <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginLeft: 'auto' }}>
          Round {round}
        </span>
      </div>

      {error ? (
        <p style={{ color: 'var(--text-error-label)', lineHeight: 1.55, fontSize: '0.88rem', fontStyle: 'italic' }}>
          ⚠ Skipped — {content}
        </p>
      ) : (
        <p style={{ color: 'var(--text)', lineHeight: 1.65, fontSize: '0.95rem', whiteSpace: 'pre-wrap' }}>
          {content}
        </p>
      )}
    </div>
  )
}

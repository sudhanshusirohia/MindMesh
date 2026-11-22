import { type CSSProperties, useRef, useState, useEffect } from 'react'

type AgentKey = 'claude' | 'chatgpt' | 'gemini'

interface AgentModel {
  id: string    // full prefixed id sent to backend, e.g. "claude/claude-sonnet-4-6"
  label: string // short display name, e.g. "Sonnet 4.6"
}

interface AgentDef {
  key: AgentKey
  label: string
  color: string
  avatar: string
  defaultModel: string
  models: AgentModel[]
}

const AGENTS: AgentDef[] = [
  {
    key: 'claude',
    label: 'Claude',
    color: '#a78bfa',
    avatar: '🟣',
    defaultModel: 'claude/claude-sonnet-4-6',
    models: [
      { id: 'claude/claude-opus-4-6',           label: 'Opus 4.6' },
      { id: 'claude/claude-sonnet-4-6',          label: 'Sonnet 4.6' },
      { id: 'claude/claude-haiku-4-5-20251001',  label: 'Haiku 4.5' },
      { id: 'claude/claude-3-5-sonnet-20241022', label: 'Sonnet 3.5' },
      { id: 'claude/claude-3-5-haiku-20241022',  label: 'Haiku 3.5' },
    ],
  },
  {
    key: 'chatgpt',
    label: 'ChatGPT',
    color: '#34d399',
    avatar: '🟢',
    defaultModel: 'codex/gpt-6-astra',
    models: [
      { id: 'codex/gpt-6-astra',  label: 'GPT-6 Astra' },
      { id: 'codex/gpt-6.1-sol',  label: 'GPT-6.1 Sol' },
      { id: 'codex/o3',           label: 'o3' },
      { id: 'codex/o4-mini',      label: 'o4-mini' },
      { id: 'codex/o3-mini',      label: 'o3-mini' },
      { id: 'codex/gpt-4.1',      label: 'GPT-4.1' },
      { id: 'codex/gpt-4o',       label: 'GPT-4o' },
    ],
  },
  {
    key: 'gemini',
    label: 'Gemini',
    color: '#60a5fa',
    avatar: '🔵',
    defaultModel: 'gemini/gemini-3.1-flash-lite',
    models: [
      { id: 'gemini/gemini-3.1-flash-lite', label: '3.1 Flash Lite' },
      { id: 'gemini/gemini-3.5-flash',      label: '3.5 Flash' },
    ],
  },
]

type AgentState = { enabled: boolean; model: string }
type AgentConfigs = Record<AgentKey, AgentState>

interface Props {
  onSubmit: (topic: string, rounds: number, agents: string[], modelOverrides: Record<string, string>) => void
  onCancel: () => void
  disabled: boolean
  isDebating: boolean
}

const s: Record<string, CSSProperties> = {
  bar: {
    padding: '0.6rem 1rem 0.75rem',
    borderTop: '1px solid var(--border)',
    background: 'var(--bg-input-bar)',
    flexShrink: 0,
  },
  innerWrap: {
    maxWidth: 800,
    margin: '0 auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.45rem',
  },
  inputRow: {
    display: 'flex',
    gap: '0.5rem',
    alignItems: 'flex-end',
  },
  textarea: {
    flex: 1,
    background: 'var(--bg-input)',
    border: '1px solid var(--border-input)',
    borderRadius: 10,
    padding: '0.65rem 0.9rem',
    color: 'var(--text)',
    fontSize: '0.95rem',
    resize: 'none',
    minHeight: 44,
    maxHeight: 160,
    lineHeight: 1.5,
    outline: 'none',
    fontFamily: 'inherit',
    overflowY: 'auto',
  },
  sendBtn: {
    height: 44,
    padding: '0 1.1rem',
    background: '#7c3aed',
    border: 'none',
    borderRadius: 8,
    color: '#fff',
    fontWeight: 700,
    cursor: 'pointer',
    fontSize: '0.9rem',
    flexShrink: 0,
    transition: 'background 0.15s',
  },
  cancelBtn: {
    height: 44,
    padding: '0 1.1rem',
    background: 'transparent',
    border: '1.5px solid #ef4444',
    borderRadius: 8,
    color: '#f87171',
    fontWeight: 700,
    cursor: 'pointer',
    fontSize: '0.9rem',
    flexShrink: 0,
  },
  controlsRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    flexWrap: 'wrap',
  },
  modelsLabel: {
    fontSize: '0.74rem',
    color: 'var(--text-dim)',
    fontWeight: 600,
    letterSpacing: '0.03em',
    flexShrink: 0,
  },
  agentGroup: {
    display: 'flex',
    alignItems: 'center',
  },
  modelSelect: {
    background: 'var(--bg-input)',
    border: '1px solid var(--border-input)',
    borderLeft: 'none',
    borderRadius: '0 6px 6px 0',
    color: 'var(--text-muted)',
    fontSize: '0.76rem',
    padding: '0.22rem 0.4rem',
    cursor: 'pointer',
    outline: 'none',
    height: 26,
    maxWidth: 110,
  },
  divider: {
    width: 1,
    height: 20,
    background: 'var(--border)',
    margin: '0 0.5rem',
    flexShrink: 0,
  },
  roundsSelect: {
    marginLeft: 'auto',
    background: 'var(--bg-input)',
    border: '1px solid var(--border-input)',
    borderRadius: 8,
    color: 'var(--text-muted)',
    fontSize: '0.82rem',
    padding: '0.3rem 0.55rem',
    cursor: 'pointer',
    outline: 'none',
    flexShrink: 0,
  },
}

function agentToggleStyle(color: string, active: boolean, hasModel: boolean): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem',
    padding: '0.22rem 0.55rem',
    borderRadius: hasModel && active ? '6px 0 0 6px' : 6,
    border: `1.5px solid ${active ? color : 'var(--border)'}`,
    borderRight: hasModel && active ? 'none' : undefined,
    background: active ? `${color}18` : 'transparent',
    color: active ? color : 'var(--text-dim)',
    fontSize: '0.78rem',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all 0.15s',
    userSelect: 'none',
    height: 26,
  }
}

export default function ChatInput({ onSubmit, onCancel, disabled, isDebating }: Props) {
  const [text, setText] = useState('')
  const [rounds, setRounds] = useState(3)
  const [configs, setConfigs] = useState<AgentConfigs>(() =>
    Object.fromEntries(AGENTS.map(a => [a.key, { enabled: true, model: a.defaultModel }])) as AgentConfigs
  )
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }, [text])

  const toggleAgent = (key: AgentKey) => {
    setConfigs(prev => {
      const enabledCount = Object.values(prev).filter(c => c.enabled).length
      if (prev[key].enabled && enabledCount === 1) return prev  // keep at least one
      return { ...prev, [key]: { ...prev[key], enabled: !prev[key].enabled } }
    })
  }

  const setModel = (key: AgentKey, model: string) => {
    setConfigs(prev => ({ ...prev, [key]: { ...prev[key], model } }))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  const submit = () => {
    const t = text.trim()
    if (!t || disabled) return
    const enabledAgents = AGENTS.filter(a => configs[a.key].enabled).map(a => a.key)
    const overrides = Object.fromEntries(
      AGENTS.filter(a => configs[a.key].enabled).map(a => [a.key, configs[a.key].model])
    )
    onSubmit(t, rounds, enabledAgents, overrides)
    setText('')
  }

  return (
    <div style={s.bar}>
      <div style={s.innerWrap}>
        {/* Main input row */}
        <div style={s.inputRow}>
          <textarea
            ref={textareaRef}
            style={s.textarea}
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a topic to debate..."
            disabled={disabled}
            rows={1}
          />
          {isDebating ? (
            <button style={s.cancelBtn} onClick={onCancel}>Cancel</button>
          ) : (
            <button
              style={{ ...s.sendBtn, opacity: disabled || !text.trim() ? 0.45 : 1 }}
              onClick={submit}
              disabled={disabled || !text.trim()}
            >
              Send
            </button>
          )}
        </div>

        {/* Controls: per-agent toggle + model selector, then rounds */}
        <div style={s.controlsRow}>
          <span style={s.modelsLabel}>Models:</span>

          {AGENTS.map((agent, i) => {
            const cfg = configs[agent.key]
            const isLast = i === AGENTS.length - 1
            return (
              <div key={agent.key} style={{ display: 'flex', alignItems: 'center' }}>
                <div style={s.agentGroup}>
                  {/* Toggle */}
                  <button
                    style={agentToggleStyle(agent.color, cfg.enabled, true)}
                    onClick={() => toggleAgent(agent.key)}
                    disabled={disabled}
                    title={cfg.enabled ? `Deselect ${agent.label}` : `Select ${agent.label}`}
                  >
                    <span style={{ fontSize: '0.85rem' }}>{agent.avatar}</span>
                    {agent.label}
                  </button>

                  {/* Model dropdown — only when enabled */}
                  {cfg.enabled && (
                    <select
                      style={{
                        ...s.modelSelect,
                        borderColor: cfg.enabled ? agent.color : 'var(--border-input)',
                        color: cfg.enabled ? agent.color : 'var(--text-dim)',
                        opacity: disabled ? 0.5 : 1,
                      }}
                      value={cfg.model}
                      onChange={e => setModel(agent.key, e.target.value)}
                      disabled={disabled}
                    >
                      {agent.models.map(m => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Divider between agents */}
                {!isLast && <div style={s.divider} />}
              </div>
            )
          })}

          <select
            style={s.roundsSelect}
            value={rounds}
            onChange={e => setRounds(Number(e.target.value))}
            disabled={disabled}
          >
            <option value={1}>1 round</option>
            <option value={2}>2 rounds</option>
            <option value={3}>3 rounds</option>
            <option value={4}>4 rounds</option>
            <option value={5}>5 rounds</option>
          </select>
        </div>
      </div>
    </div>
  )
}

import { type CSSProperties, useRef, useState, useEffect, useCallback } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import type { AttachmentPreview } from '../hooks/useChat'
import type { AttachmentItem } from '../api/client'

// Use bundled worker so no CDN needed
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.mjs',
  import.meta.url,
).toString()

// ── Web Speech API type declarations ─────────────────────────────────────────
interface SpeechRecognitionAlternative { transcript: string; confidence: number }
interface SpeechRecognitionResult { isFinal: boolean; length: number; [index: number]: SpeechRecognitionAlternative }
interface SpeechRecognitionResultList { length: number; [index: number]: SpeechRecognitionResult }
interface SpeechRecognitionEvent extends Event { resultIndex: number; results: SpeechRecognitionResultList }
interface SpeechRecognition extends EventTarget {
  continuous: boolean; interimResults: boolean; lang: string
  onstart: ((ev: Event) => void) | null
  onend: ((ev: Event) => void) | null
  onresult: ((ev: SpeechRecognitionEvent) => void) | null
  onerror: ((ev: Event) => void) | null
  start(): void; stop(): void
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getSR = (): (new () => SpeechRecognition) | null => (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null
const hasSpeechRecognition = typeof window !== 'undefined' && getSR() !== null

type AgentKey = 'claude' | 'chatgpt' | 'gemini'

interface AgentModel {
  id: string
  label: string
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

interface AttachmentFile {
  id: string
  name: string
  kind: 'image' | 'text'
  dataUrl: string    // "data:...;base64,..." for images
  textContent: string
  mimeType: string
}

interface Props {
  onSubmit: (
    topic: string,
    rounds: number,
    agents: string[],
    modelOverrides: Record<string, string>,
    attachments: AttachmentItem[],
    attachmentPreviews: AttachmentPreview[],
  ) => void
  onCancel: () => void
  disabled: boolean
  isDebating: boolean
}

const ACCEPTED_TEXT_EXTS = '.txt,.md,.py,.js,.ts,.jsx,.tsx,.json,.csv,.xml,.html,.css,.yaml,.yml,.sh,.rs,.go,.java,.cpp,.c,.h,.swift,.kt,.rb,.php,.sql'
const MAX_FILE_BYTES = 10 * 1024 * 1024  // 10 MB

async function extractPdfText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise
  const pages: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const pageText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
    pages.push(`[Page ${i}]\n${pageText}`)
  }
  return pages.join('\n\n')
}

const s: Record<string, CSSProperties> = {
  bar: {
    padding: '0.5rem 1rem 0.75rem',
    borderTop: '1px solid var(--border)',
    background: 'var(--bg-input-bar)',
    flexShrink: 0,
  },
  innerWrap: {
    maxWidth: 800,
    margin: '0 auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.4rem',
  },
  previewRow: {
    display: 'flex',
    gap: '0.4rem',
    flexWrap: 'wrap',
    paddingBottom: '0.1rem',
  },
  chip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem',
    background: 'var(--bg-input)',
    border: '1px solid var(--border-input)',
    borderRadius: 8,
    padding: '0.2rem 0.4rem',
    fontSize: '0.76rem',
    color: 'var(--text-muted)',
    maxWidth: 200,
  },
  chipThumb: {
    width: 28,
    height: 22,
    objectFit: 'cover',
    borderRadius: 4,
    flexShrink: 0,
  },
  chipIcon: {
    fontSize: '0.9rem',
    flexShrink: 0,
  },
  chipName: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: 110,
  },
  chipRemove: {
    background: 'none',
    border: 'none',
    color: 'var(--text-dim)',
    cursor: 'pointer',
    padding: '0 0.1rem',
    fontSize: '0.9rem',
    lineHeight: 1,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
  },
  inputRow: {
    display: 'flex',
    gap: '0.4rem',
    alignItems: 'flex-end',
  },
  iconBtn: {
    height: 44,
    width: 36,
    background: 'transparent',
    border: '1px solid var(--border-input)',
    borderRadius: 8,
    color: 'var(--text-dim)',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    transition: 'color 0.15s, border-color 0.15s',
  },
  micActive: {
    height: 44,
    width: 36,
    background: 'rgba(239,68,68,0.12)',
    border: '1px solid #ef4444',
    borderRadius: 8,
    color: '#ef4444',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
  recordingDot: {
    width: 7,
    height: 7,
    borderRadius: '50%',
    background: '#ef4444',
    animation: 'pulse 1s infinite',
    flexShrink: 0,
  },
}

function agentToggleStyle(color: string, active: boolean): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem',
    padding: '0.22rem 0.55rem',
    borderRadius: active ? '6px 0 0 6px' : 6,
    border: `1.5px solid ${active ? color : 'var(--border)'}`,
    borderRight: active ? 'none' : undefined,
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

// SVG icons
const PaperclipIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
  </svg>
)

const MicIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 1a4 4 0 0 1 4 4v7a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4z"/>
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    <line x1="12" y1="19" x2="12" y2="23" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    <line x1="8" y1="23" x2="16" y2="23" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
  </svg>
)


export default function ChatInput({ onSubmit, onCancel, disabled, isDebating }: Props) {
  const [text, setText] = useState('')
  const [rounds, setRounds] = useState(3)
  const [configs, setConfigs] = useState<AgentConfigs>(() =>
    Object.fromEntries(AGENTS.map(a => [a.key, { enabled: true, model: a.defaultModel }])) as AgentConfigs
  )
  const [attachments, setAttachments] = useState<AttachmentFile[]>([])
  const [recording, setRecording] = useState(false)
  const [interimText, setInterimText] = useState('')

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const recognitionRef = useRef<SpeechRecognition | null>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }, [text])

  // ── Voice input ────────────────────────────────────────────────────────────

  const startRecording = useCallback(() => {
    const SR = getSR()
    if (!SR) return

    const recognition = new SR()
    recognition.continuous = false
    recognition.interimResults = true
    recognition.lang = 'en-US'

    recognition.onstart = () => setRecording(true)
    recognition.onend = () => {
      setRecording(false)
      setInterimText('')
    }
    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let final = ''
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript
        if (event.results[i].isFinal) final += t
        else interim += t
      }
      if (final) {
        setText(prev => {
          const sep = prev && !prev.endsWith(' ') ? ' ' : ''
          return prev + sep + final
        })
        setInterimText('')
      } else {
        setInterimText(interim)
      }
    }
    recognition.onerror = () => {
      setRecording(false)
      setInterimText('')
    }

    recognitionRef.current = recognition
    recognition.start()
  }, [])

  const stopRecording = useCallback(() => {
    recognitionRef.current?.stop()
    setRecording(false)
    setInterimText('')
  }, [])

  // ── File upload ────────────────────────────────────────────────────────────

  const handleFiles = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''

    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) {
        alert(`"${file.name}" is too large (max 10 MB).`)
        continue
      }

      const isImage = file.type.startsWith('image/')
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')

      if (isImage) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result as string)
          reader.onerror = reject
          reader.readAsDataURL(file)
        })
        setAttachments(prev => [...prev, {
          id: `${Date.now()}-${Math.random()}`,
          name: file.name,
          kind: 'image',
          dataUrl,
          textContent: '',
          mimeType: file.type,
        }])
      } else if (isPdf) {
        try {
          const textContent = await extractPdfText(file)
          setAttachments(prev => [...prev, {
            id: `${Date.now()}-${Math.random()}`,
            name: file.name,
            kind: 'text',
            dataUrl: '',
            textContent,
            mimeType: 'application/pdf',
          }])
        } catch {
          alert(`Could not extract text from "${file.name}". The PDF may be scanned or image-only.`)
        }
      } else {
        const textContent = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result as string)
          reader.onerror = reject
          reader.readAsText(file)
        })
        setAttachments(prev => [...prev, {
          id: `${Date.now()}-${Math.random()}`,
          name: file.name,
          kind: 'text',
          dataUrl: '',
          textContent,
          mimeType: file.type || 'text/plain',
        }])
      }
    }
  }, [])

  const removeAttachment = useCallback((id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id))
  }, [])

  // ── Submit ─────────────────────────────────────────────────────────────────

  const toggleAgent = (key: AgentKey) => {
    setConfigs(prev => {
      const enabledCount = Object.values(prev).filter(c => c.enabled).length
      if (prev[key].enabled && enabledCount === 1) return prev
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
    if ((!t && attachments.length === 0) || disabled) return

    const enabledAgents = AGENTS.filter(a => configs[a.key].enabled).map(a => a.key)
    const overrides = Object.fromEntries(
      AGENTS.filter(a => configs[a.key].enabled).map(a => [a.key, configs[a.key].model])
    )

    // Convert to API-ready format
    const apiAttachments: AttachmentItem[] = attachments.map(a => ({
      name: a.name,
      mime_type: a.mimeType,
      data: a.kind === 'image' ? a.dataUrl.split(',')[1] : a.textContent,
      attachment_type: a.kind,
    }))

    // Preview-only data for display in chat
    const previews: AttachmentPreview[] = attachments.map(a => ({
      kind: a.kind,
      name: a.name,
      dataUrl: a.kind === 'image' ? a.dataUrl : '',
    }))

    onSubmit(t || `[${attachments.length} file${attachments.length > 1 ? 's' : ''} attached]`, rounds, enabledAgents, overrides, apiAttachments, previews)
    setText('')
    setAttachments([])
  }

  const displayText = text + (interimText ? (text ? ' ' : '') + interimText : '')

  return (
    <div style={s.bar}>
      <div style={s.innerWrap}>
        {/* Attachment preview chips */}
        {attachments.length > 0 && (
          <div style={s.previewRow}>
            {attachments.map(a => (
              <div key={a.id} style={s.chip}>
                {a.kind === 'image' ? (
                  <img src={a.dataUrl} style={s.chipThumb} alt={a.name} />
                ) : a.mimeType === 'application/pdf' ? (
                  <span style={s.chipIcon}>📕</span>
                ) : (
                  <span style={s.chipIcon}>📄</span>
                )}
                <span style={s.chipName} title={a.name}>{a.name}</span>
                <button
                  style={s.chipRemove}
                  onClick={() => removeAttachment(a.id)}
                  disabled={disabled}
                  title="Remove"
                >×</button>
              </div>
            ))}
          </div>
        )}

        {/* Main input row */}
        <div style={s.inputRow}>
          {/* Paperclip */}
          <button
            style={{ ...s.iconBtn, color: attachments.length > 0 ? '#7c3aed' : undefined }}
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled}
            title="Attach file (image or text)"
          >
            <PaperclipIcon />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={`image/*,.pdf,${ACCEPTED_TEXT_EXTS}`}
            style={{ display: 'none' }}
            onChange={handleFiles}
          />

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            style={{
              ...s.textarea,
              color: interimText ? 'var(--text-muted)' : 'var(--text)',
            }}
            value={displayText}
            onChange={e => {
              if (!recording) setText(e.target.value)
            }}
            onKeyDown={handleKeyDown}
            placeholder="Ask anything or start a debate…"
            disabled={disabled}
            rows={1}
            readOnly={recording}
          />

          {/* Mic button */}
          {hasSpeechRecognition && (
            <button
              style={recording ? s.micActive : s.iconBtn}
              onClick={recording ? stopRecording : startRecording}
              disabled={disabled}
              title={recording ? 'Stop recording' : 'Voice input'}
            >
              {recording ? <span style={s.recordingDot} /> : <MicIcon />}
            </button>
          )}

          {/* Send / Cancel */}
          {isDebating ? (
            <button style={s.cancelBtn} onClick={onCancel}>Cancel</button>
          ) : (
            <button
              style={{
                ...s.sendBtn,
                opacity: disabled || (!text.trim() && attachments.length === 0) ? 0.45 : 1,
              }}
              onClick={submit}
              disabled={disabled || (!text.trim() && attachments.length === 0)}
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
                  <button
                    style={agentToggleStyle(agent.color, cfg.enabled)}
                    onClick={() => toggleAgent(agent.key)}
                    disabled={disabled}
                    title={cfg.enabled ? `Deselect ${agent.label}` : `Select ${agent.label}`}
                  >
                    <span style={{ fontSize: '0.85rem' }}>{agent.avatar}</span>
                    {agent.label}
                  </button>
                  {cfg.enabled && (
                    <select
                      style={{
                        ...s.modelSelect,
                        borderColor: agent.color,
                        color: agent.color,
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

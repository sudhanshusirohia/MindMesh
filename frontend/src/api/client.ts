const BASE = ''  // Vite proxy handles /debate -> localhost:8000

export interface ChatSession {
  session_id: string
  title: string
  created_at: string
  updated_at: string
  debate_count: number
}

export interface AgentResponse {
  agent: 'claude' | 'chatgpt' | 'gemini'
  round: number
  content: string
  error?: boolean
}

export interface RoundResult {
  round: number
  responses: AgentResponse[]
}

export interface AgentSummary {
  agent: string
  key_points: string[]
  stance: string
}

export interface FinalReport {
  topic: string
  rounds_completed: number
  agent_summaries: AgentSummary[]
  agreements: string[]
  disagreements: string[]
  recommendation: string
}

export interface DebateResult {
  debate_id: string
  topic: string
  rounds: RoundResult[]
  final_report: FinalReport | null
  status: string
  created_at: string
  total_rounds?: number
}

export interface DebateHistoryItem {
  debate_id: string
  topic: string
  status: string
  created_at: string
  rounds_completed: number
}

export interface AttachmentItem {
  name: string
  mime_type: string
  data: string               // base64 (no prefix) for images; plain text for text files
  attachment_type: 'image' | 'text'
}

export interface DirectResult {
  message_id: string
  topic: string
  content: string
  status: string
  created_at: string
}

export interface SessionMessageItem {
  item_type: 'debate' | 'direct'
  id: string
  topic: string
  status: string
  created_at: string
}

export type SSEEventType =
  | 'router_decision'
  | 'direct_start'
  | 'direct_chunk'
  | 'direct_end'
  | 'round_start'
  | 'agent_response'
  | 'round_end'
  | 'synthesis_start'
  | 'synthesis_chunk'
  | 'final_report'
  | 'error'

export interface SSEMessage {
  type: SSEEventType
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any
}

export async function createSession(title: string): Promise<{ session_id: string; title: string }> {
  const res = await fetch(`${BASE}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  if (!res.ok) throw new Error(`Failed to create session: ${res.statusText}`)
  return res.json()
}

export async function listSessions(): Promise<ChatSession[]> {
  const res = await fetch(`${BASE}/sessions`)
  if (!res.ok) throw new Error(`Failed to list sessions: ${res.statusText}`)
  return res.json()
}

export async function listSessionDebates(sessionId: string): Promise<DebateHistoryItem[]> {
  const res = await fetch(`${BASE}/sessions/${sessionId}/debates`)
  if (!res.ok) throw new Error(`Failed to list session debates: ${res.statusText}`)
  return res.json()
}

export async function startDebate(
  topic: string,
  rounds: number,
  sessionId?: string,
  agents?: string[],
  modelOverrides?: Record<string, string>,
): Promise<string> {
  const res = await fetch(`${BASE}/debate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic,
      rounds,
      session_id: sessionId,
      agents,
      model_overrides: modelOverrides,
    }),
  })
  if (!res.ok) throw new Error(`Failed to start debate: ${res.statusText}`)
  const json = await res.json()
  return json.debate_id as string
}

export async function renameSession(sessionId: string, title: string): Promise<void> {
  const res = await fetch(`${BASE}/sessions/${sessionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  if (!res.ok) throw new Error(`Failed to rename session: ${res.statusText}`)
}

export async function deleteSession(sessionId: string): Promise<void> {
  const res = await fetch(`/sessions/${sessionId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to delete session: ${res.statusText}`)
}

export async function cancelDebate(debateId: string): Promise<void> {
  const res = await fetch(`${BASE}/debate/${debateId}`, { method: 'DELETE' })
  if (!res.ok && res.status !== 409) throw new Error(`Failed to cancel: ${res.statusText}`)
}

export function connectToStream(
  debateId: string,
  onEvent: (msg: SSEMessage) => void,
  onError?: (err: Event) => void,
): EventSource {
  const es = new EventSource(`${BASE}/debate/${debateId}/stream`)

  const types: SSEEventType[] = [
    'round_start',
    'agent_response',
    'round_end',
    'synthesis_start',
    'synthesis_chunk',
    'final_report',
    'error',
  ]

  for (const type of types) {
    es.addEventListener(type, (e: MessageEvent) => {
      onEvent({ type, data: JSON.parse(e.data) })
    })
  }

  if (onError) es.onerror = onError

  return es
}

export async function getDebateResult(debateId: string): Promise<DebateResult> {
  const res = await fetch(`${BASE}/debate/${debateId}`)
  if (!res.ok) throw new Error(`Failed to fetch debate: ${res.statusText}`)
  return res.json()
}

export async function resumeDebate(debateId: string): Promise<void> {
  const res = await fetch(`${BASE}/debate/${debateId}/resume`, { method: 'POST' })
  if (!res.ok) throw new Error(`Failed to resume debate: ${res.statusText}`)
}

export function connectToResumeStream(
  debateId: string,
  onEvent: (msg: SSEMessage) => void,
  onError?: (err: Event) => void,
): EventSource {
  const es = new EventSource(`${BASE}/debate/${debateId}/resume/stream`)

  const types: SSEEventType[] = [
    'round_start',
    'agent_response',
    'round_end',
    'synthesis_start',
    'synthesis_chunk',
    'final_report',
    'error',
  ]

  for (const type of types) {
    es.addEventListener(type, (e: MessageEvent) => {
      onEvent({ type, data: JSON.parse(e.data) })
    })
  }

  if (onError) es.onerror = onError

  return es
}

export async function listDebates(): Promise<DebateHistoryItem[]> {
  const res = await fetch(`${BASE}/debates`)
  if (!res.ok) throw new Error(`Failed to fetch history: ${res.statusText}`)
  return res.json()
}

export async function sendChat(
  topic: string,
  rounds: number,
  sessionId?: string,
  agents?: string[],
  modelOverrides?: Record<string, string>,
  attachments?: AttachmentItem[],
): Promise<string> {
  const res = await fetch(`${BASE}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic,
      rounds,
      session_id: sessionId,
      agents,
      model_overrides: modelOverrides,
      attachments: attachments?.length ? attachments : undefined,
    }),
  })
  if (!res.ok) throw new Error(`Failed to send chat: ${res.statusText}`)
  const json = await res.json()
  return json.message_id as string
}

export async function cancelChat(messageId: string): Promise<void> {
  const res = await fetch(`${BASE}/chat/${messageId}`, { method: 'DELETE' })
  if (!res.ok && res.status !== 410) throw new Error(`Failed to cancel: ${res.statusText}`)
}

export function connectToChatStream(
  messageId: string,
  onEvent: (msg: SSEMessage) => void,
  onError?: (err: Event) => void,
): EventSource {
  const es = new EventSource(`${BASE}/chat/${messageId}/stream`)

  const types: SSEEventType[] = [
    'router_decision',
    'direct_start',
    'direct_chunk',
    'direct_end',
    'round_start',
    'agent_response',
    'round_end',
    'synthesis_start',
    'synthesis_chunk',
    'final_report',
    'error',
  ]

  for (const type of types) {
    es.addEventListener(type, (e: MessageEvent) => {
      onEvent({ type, data: JSON.parse(e.data) })
    })
  }

  if (onError) es.onerror = onError

  return es
}

export async function getDirectResult(messageId: string): Promise<DirectResult> {
  const res = await fetch(`${BASE}/direct/${messageId}`)
  if (!res.ok) throw new Error(`Failed to fetch direct message: ${res.statusText}`)
  return res.json()
}

export async function listSessionMessages(sessionId: string): Promise<SessionMessageItem[]> {
  const res = await fetch(`${BASE}/sessions/${sessionId}/messages`)
  if (!res.ok) throw new Error(`Failed to list session messages: ${res.statusText}`)
  return res.json()
}

export interface Memory {
  id: string
  content: string
  created_at: string
  updated_at: string
  is_active: boolean
}

export async function listMemories(): Promise<Memory[]> {
  const res = await fetch(`${BASE}/memories`)
  if (!res.ok) throw new Error(`Failed to list memories: ${res.statusText}`)
  return res.json()
}

export async function addMemory(content: string): Promise<Memory> {
  const res = await fetch(`${BASE}/memories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })
  if (!res.ok) throw new Error(`Failed to add memory: ${res.statusText}`)
  return res.json()
}

export async function updateMemory(id: string, content: string): Promise<void> {
  const res = await fetch(`${BASE}/memories/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })
  if (!res.ok) throw new Error(`Failed to update memory: ${res.statusText}`)
}

export async function deleteMemory(id: string): Promise<void> {
  const res = await fetch(`${BASE}/memories/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to delete memory: ${res.statusText}`)
}

export async function clearAllMemories(): Promise<void> {
  const res = await fetch(`${BASE}/memories`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to clear memories: ${res.statusText}`)
}

export async function getMemoryEnabled(): Promise<boolean> {
  const res = await fetch(`${BASE}/settings/memory`)
  if (!res.ok) throw new Error(`Failed to get memory setting: ${res.statusText}`)
  const data = await res.json()
  return data.enabled as boolean
}

export async function setMemoryEnabled(enabled: boolean): Promise<void> {
  const res = await fetch(`${BASE}/settings/memory`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
  if (!res.ok) throw new Error(`Failed to set memory setting: ${res.statusText}`)
}

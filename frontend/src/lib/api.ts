/**
 * Typed API client for the C2PCT FastAPI backend.
 * All fetch calls go through this module — never inline fetch in components.
 */

import type {
  CardsGroupedByPhase,
  CardInteraction,
  SessionCreateResponse,
  CompleteSessionResponse,
} from '@/types'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

// ─── Types ───────────────────────────────────────────────────────────────────
export enum ActionTakenEnum {
  NEXT_STEP = 'next_step',
  NEW_CARD = 'new_card',
  COMPLETED = 'completed',
}

export interface CardInteraction {
  card_id: string
  phase: string
  question_text: string
  user_answer: string
  user_questions?: string
  rating?: string
  timestamp: string
  action_taken: ActionTakenEnum | 'next_step' | 'new_card' | 'completed'
  time_spent_seconds: number
}

// ─── Sessions ─────────────────────────────────────────────────────────────────

export async function createSession(preConfidence?: number, scenarioType?: 'worst_case' | 'best_case', token?: string | null): Promise<SessionCreateResponse> {
  const body: Record<string, unknown> = {}
  if (preConfidence !== undefined) body.pre_confidence = preConfidence
  if (scenarioType !== undefined) body.scenario_type = scenarioType

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${API_URL}/api/sessions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new Error(`Failed to create session: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<SessionCreateResponse>
}

// src/lib/api.ts
// src/lib/api.ts

export async function completeSession(
  sessionId: string,
  interactions: CardInteraction[],
  phaseEvaluations: { phase: string; perceived_difficulty: number }[],
  postEvaluations?: {
    post_confidence: number | null
    post_satisfaction: number | null
    post_cognitive_load: number | null
    transition_reflection?: string | null
  }
): Promise<CompleteSessionResponse> {
  // Ensure every interaction item has valid enum strings and integer numbers
  const sanitizedInteractions = (interactions || []).map((item, index, arr) => ({
    ...item,
    user_questions: item.user_questions || '',
    action_taken: item.action_taken || (index === arr.length - 1 ? 'completed' : 'next_step'),
    time_spent_seconds: typeof item.time_spent_seconds === 'number' && item.time_spent_seconds >= 0
      ? Math.round(item.time_spent_seconds)
      : 0,
  }))

  const payload = {
    interactions: sanitizedInteractions,
    phase_evaluations: phaseEvaluations || [],
    ...(postEvaluations ? {
      post_confidence: postEvaluations.post_confidence ? Number(postEvaluations.post_confidence) : 5,
      post_satisfaction: postEvaluations.post_satisfaction ? Number(postEvaluations.post_satisfaction) : 5,
      post_cognitive_load: postEvaluations.post_cognitive_load ? Number(postEvaluations.post_cognitive_load) : 5,
      transition_reflection: postEvaluations.transition_reflection?.trim() || null,
    } : {})
  }

  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const errorData = await res.json().catch(() => null)
    const detailMessage = errorData?.detail
      ? JSON.stringify(errorData.detail)
      : `${res.status} ${res.statusText}`

    throw new Error(`Failed to complete session: ${detailMessage}`)
  }

  return res.json() as Promise<CompleteSessionResponse>
}

export async function fetchSessionResults(sessionId: string): Promise<unknown> {
  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/results`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch session results: ${res.status} ${res.statusText}`)
  }
  return res.json()
}

export async function uploadAudio(sessionId: string, file: File): Promise<unknown> {
  const formData = new FormData()
  formData.append('file', file)
  
  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/audio`, {
    method: 'POST',
    body: formData, // Do not set Content-Type, browser will set it with boundary
  })
  
  if (!res.ok) {
    throw new Error(`Failed to upload audio: ${res.status} ${res.statusText}`)
  }
  return res.json()
}

export async function getFacilitatorMessage(
  sessionId: string,
  currentPhase: string
): Promise<{ message: string }> {
  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/agent/facilitator`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ current_phase: currentPhase }),
  })
  if (!res.ok) throw new Error(`Failed to get Facilitator message`)
  return res.json()
}

export async function getCoachMessage(
  sessionId: string,
  currentPhase: string,
  strategyName: string,
  userAnswer?: string
): Promise<{ message: string }> {
  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/agent/coach`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      current_phase: currentPhase,
      strategy_name: strategyName,
      user_answer: userAnswer || null,
    }),
  })
  if (!res.ok) throw new Error(`Failed to get Coach message`)
  return res.json()
}

export async function getCreativityMessage(
  sessionId: string,
  currentPhase: string,
  cardText: string
): Promise<{ message: string }> {
  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/agent/creativity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      current_phase: currentPhase,
      card_text: cardText,
    }),
  })
  if (!res.ok) throw new Error(`Failed to get Creativity message`)
  return res.json()
}

// ─── Cards ────────────────────────────────────────────────────────────────────

export async function fetchCards(discipline?: string): Promise<CardsGroupedByPhase> {
  const url = discipline ? `${API_URL}/api/cards?discipline=${discipline}` : `${API_URL}/api/cards`
  const res = await fetch(url, {
    // Cards are static — cache aggressively on the client
    next: { revalidate: 3600 },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch cards: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<CardsGroupedByPhase>
}

// ─── Workshops ────────────────────────────────────────────────────────────────

export async function fetchWorkshops(token: string) {
  const res = await fetch(`${API_URL}/api/workshops`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) {
    const err = new Error(`Failed to fetch workshops: ${res.status}`) as Error & { status?: number }
    err.status = res.status
    throw err
  }
  return res.json()
}

export async function createWorkshop(token: string, nom: string) {
  const res = await fetch(`${API_URL}/api/workshops`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ nom })
  })
  if (!res.ok) throw new Error('Failed to create workshop')
  return res.json()
}

export async function fetchWorkshopDetails(token: string, workshopId: string) {
  const res = await fetch(`${API_URL}/api/workshops/${workshopId}`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) throw new Error('Failed to fetch workshop')
  return res.json()
}

export async function inviteToWorkshop(token: string, workshopId: string, email: string) {
  const res = await fetch(`${API_URL}/api/workshops/${workshopId}/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ email })
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.detail || 'Failed to invite user')
  }
  return res.json()
}

export async function fetchPendingInvitations(token: string) {
  const res = await fetch(`${API_URL}/api/workshops/invitations/pending`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) throw new Error('Failed to fetch invitations')
  return res.json()
}

export async function acceptInvitation(token: string, inviteId: string) {
  const res = await fetch(`${API_URL}/api/workshops/invitations/${inviteId}/accept`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) throw new Error('Failed to accept invitation')
  return res.json()
}

export async function startWorkshopSession(token: string, workshopId: string) {
  const res = await fetch(`${API_URL}/api/workshops/${workshopId}/sessions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) throw new Error('Failed to start session')
  return res.json()
}

export async function fetchActiveWorkshopSessions(token: string, workshopId: string) {
  const res = await fetch(`${API_URL}/api/workshops/${workshopId}/sessions/active`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) throw new Error('Failed to fetch active sessions')
  return res.json()
}

// ─── Agent Conversations (Socratic Dialogue) ──────────────────────────────────

export interface ChatMessage {
  role: 'human' | 'assistant'
  content: string
}

export interface StartConversationResult {
  conversation_id: string
  message: string
}

export async function startAgentConversation(
  token: string,
  agentType: 'coach' | 'creativity',
  cPctPhase: string,
  context: Record<string, string>,
  sessionId?: string,
): Promise<StartConversationResult> {
  const res = await fetch(`${API_URL}/api/agent/conversations/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      agent_type: agentType,
      c2pct_phase: cPctPhase,
      context,
      session_id: sessionId ?? null,
    }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.detail || 'Failed to start agent conversation')
  }
  return res.json()
}

export async function replyToAgentConversation(
  token: string,
  conversationId: string,
  userMessage: string,
): Promise<{ message: string }> {
  const res = await fetch(`${API_URL}/api/agent/conversations/${conversationId}/reply`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ user_message: userMessage }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.detail || 'Failed to send reply')
  }
  return res.json()
}

export async function concludeAgentConversation(
  token: string,
  conversationId: string,
): Promise<void> {
  const res = await fetch(`${API_URL}/api/agent/conversations/${conversationId}/conclude`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.detail || 'Failed to conclude conversation')
  }
}

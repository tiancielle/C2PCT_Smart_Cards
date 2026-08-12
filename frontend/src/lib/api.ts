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

// ─── Sessions ─────────────────────────────────────────────────────────────────

export async function createSession(preConfidence?: number, scenarioType?: 'worst_case' | 'best_case'): Promise<SessionCreateResponse> {
  const body: Record<string, unknown> = {}
  if (preConfidence !== undefined) body.pre_confidence = preConfidence
  if (scenarioType !== undefined) body.scenario_type = scenarioType
  
  const res = await fetch(`${API_URL}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new Error(`Failed to create session: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<SessionCreateResponse>
}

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
  const payload = {
    interactions,
    phase_evaluations: phaseEvaluations,
    ...(postEvaluations || {})
  }
  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    throw new Error(`Failed to complete session: ${res.status} ${res.statusText}`)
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

export async function fetchCards(): Promise<CardsGroupedByPhase> {
  const res = await fetch(`${API_URL}/api/cards`, {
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

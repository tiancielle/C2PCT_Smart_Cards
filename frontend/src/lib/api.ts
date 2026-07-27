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

export async function createSession(): Promise<SessionCreateResponse> {
  const res = await fetch(`${API_URL}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
  if (!res.ok) {
    throw new Error(`Failed to create session: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<SessionCreateResponse>
}

export async function completeSession(
  sessionId: string,
  interactions: CardInteraction[],
): Promise<CompleteSessionResponse> {
  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ interactions }),
  })
  if (!res.ok) {
    throw new Error(`Failed to complete session: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<CompleteSessionResponse>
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

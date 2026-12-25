// Shared TypeScript types — mirror the backend Pydantic schemas

export type CardPhase =
  | 'understand'
  | 'decompose'
  | 'structure'
  | 'transfer_generalize'
  | 'communicate'
  | 'evaluate_improve'
  | 'metacognition'

export type RatingEnum = 'like' | 'dislike' | 'none'

export type ActionTakenEnum = 'next_step' | 'new_card' | 'completed'

export interface Card {
  id: string
  phase: CardPhase
  question_text: string
  translations?: Record<string, string>
  order_in_phase: number
  fos_type: string | null
  strategy?: string
  // Rich content fields (Phase 10)
  context?: string | null
  example?: Record<string, string> | null
  situation?: string | null
  use_the_card_to_ask?: string | null
  possible_outcomes?: string | null
  resolved_example?: string | null
}

export interface CardsGroupedByPhase {
  understand?: Card[]
  decompose?: Card[]
  structure?: Card[]
  transfer_generalize?: Card[]
  communicate?: Card[]
  evaluate_improve?: Card[]
  metacognition?: Card[]
}

/** Mirrors backend CardInteraction schema — element of the JSONB card_sequence */
export interface CardInteraction {
  card_id: string
  phase: CardPhase
  action?: 'drawn' | 'skipped'
  rating: RatingEnum
  action_taken: ActionTakenEnum
  timestamp: string             // ISO 8601 UTC
  time_spent_seconds: number
  user_answer: string | null    // Free-text answer to the card question; null if left blank
  user_questions?: string | null
  question_text: string
  ai_synthesis?: string | null
}

export interface SessionCreateResponse {
  session_id: string
  created_at: string
}

export interface CompleteSessionResponse {
  session_id: string
  completed_at: string | null  // null while a group session is still running
  interaction_count: number
}

export interface CoachResponse {
  ai_feedback: string
}

/** Mirrors backend WorkshopParticipantResponse */
export interface WorkshopParticipant {
  user_id: string
  email: string
  role: string
  joined_at: string
}

/** Mirrors backend WorkshopResponse */
export interface Workshop {
  id: string
  nom: string
  admin_id: string
  created_at: string
  participants: WorkshopParticipant[]
  invitations: Array<{ id: string; workshop_id: string; email: string; status: string; created_at: string }>
}

/** Element of GET /api/workshops/invitations/pending */
export interface PendingInvitation {
  id: string
  workshop_name: string
  admin_email: string
  created_at: string
}

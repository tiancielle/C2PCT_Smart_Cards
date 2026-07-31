// Shared TypeScript types — mirror the backend Pydantic schemas

export type CardPhase =
  | 'problem_focused'
  | 'solution_focused'
  | 'continuous_development'

export type RatingEnum = 'like' | 'dislike' | 'none'

export type ActionTakenEnum = 'next_step' | 'new_card' | 'completed'

export interface Card {
  id: string
  phase: CardPhase
  question_text: string
  order_in_phase: number
}

export interface CardsGroupedByPhase {
  problem_focused: Card[]
  solution_focused: Card[]
  continuous_development: Card[]
}

/** Mirrors backend CardInteraction schema — element of the JSONB card_sequence */
export interface CardInteraction {
  card_id: string
  phase: CardPhase
  rating: RatingEnum
  action_taken: ActionTakenEnum
  timestamp: string             // ISO 8601 UTC
  time_spent_seconds: number
  user_answer: string | null    // Free-text answer to the card question; null if left blank
}

export interface SessionCreateResponse {
  session_id: string
  created_at: string
}

export interface CompleteSessionResponse {
  session_id: string
  completed_at: string
  interaction_count: number
}

export interface CoachResponse {
  ai_feedback: string
}

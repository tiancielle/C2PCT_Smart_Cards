'use client'

/**
 * Zustand session store — persisted to localStorage so a page refresh
 * doesn't lose the user's progress.
 *
 * Tracks:
 *  - session_id           anonymous UUID from the backend
 *  - currentPhase         which of the 3 C2PCT phases the user is in
 *  - phaseCardIndices     per-phase card index (so each phase cycles independently)
 *  - cards                full card deck from GET /api/cards
 *  - userInteractions     ordered list of all card interactions for submission
 *  - currentRating        like | dislike | none for the card currently shown
 *  - currentAnswer        the user's free-text answer for the card currently shown
 *  - isCompleted          true once the session has been submitted
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type {
  Card,
  CardInteraction,
  CardPhase,
  CardsGroupedByPhase,
  RatingEnum,
} from '@/types'

// ─── Constants ─────────────────────────────────────────────────────────────────

export const PHASE_ORDER: CardPhase[] = [
  'problem_focused',
  'solution_focused',
  'continuous_development',
]

export const PHASE_LABELS: Record<CardPhase, string> = {
  problem_focused: 'Problem-Focused',
  solution_focused: 'Solution-Focused',
  continuous_development: 'Continuous Development',
}

export const PHASE_DESCRIPTIONS: Record<CardPhase, string> = {
  problem_focused: 'Understand and frame the problem deeply before jumping to solutions.',
  solution_focused: 'Explore, decompose, and design your approach systematically.',
  continuous_development: 'Reflect, iterate, and improve your thinking over time.',
}

// ─── Store types ──────────────────────────────────────────────────────────────

interface PhaseIndices {
  problem_focused: number
  solution_focused: number
  continuous_development: number
}

interface SessionState {
  // State
  sessionId: string | null
  currentPhase: CardPhase
  phaseCardIndices: PhaseIndices
  cards: CardsGroupedByPhase | null
  userInteractions: CardInteraction[]
  isCompleted: boolean
  currentRating: RatingEnum
  currentAnswer: string

  // Actions
  setSession: (id: string) => void
  setCards: (cards: CardsGroupedByPhase) => void
  setCurrentRating: (rating: RatingEnum) => void
  setCurrentAnswer: (answer: string) => void

  /** Record the current card interaction and advance to the next card in this phase. */
  goToNextCard: (timeSpentSeconds: number) => void

  /**
   * Record the current card interaction and advance to the next phase.
   * Returns 'completed' if this was the last phase, 'advanced' otherwise.
   */
  goToNextPhase: (timeSpentSeconds: number) => 'completed' | 'advanced'

  /** Get the card currently being shown. */
  getCurrentCard: () => Card | null

  /** 0-based index of the current phase in PHASE_ORDER. */
  getCurrentPhaseIndex: () => number

  reset: () => void
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getPhaseCards(cards: CardsGroupedByPhase, phase: CardPhase): Card[] {
  return cards[phase] ?? []
}

function buildInteraction(
  card: Card,
  rating: RatingEnum,
  actionTaken: CardInteraction['action_taken'],
  timeSpentSeconds: number,
  userAnswer: string,
): CardInteraction {
  return {
    card_id: card.id,
    phase: card.phase,
    rating,
    action_taken: actionTaken,
    timestamp: new Date().toISOString(),
    time_spent_seconds: Math.max(0, Math.round(timeSpentSeconds)),
    user_answer: userAnswer.trim() !== '' ? userAnswer.trim() : null,
  }
}

// ─── Store ────────────────────────────────────────────────────────────────────

const initialPhaseIndices: PhaseIndices = {
  problem_focused: 0,
  solution_focused: 0,
  continuous_development: 0,
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set, get) => ({
      // ── Initial state ──────────────────────────────────────────────────────
      sessionId: null,
      currentPhase: 'problem_focused',
      phaseCardIndices: { ...initialPhaseIndices },
      cards: null,
      userInteractions: [],
      isCompleted: false,
      currentRating: 'none',
      currentAnswer: '',

      // ── Setters ───────────────────────────────────────────────────────────
      setSession: (id) => set({ sessionId: id }),
      setCards: (cards) => set({ cards }),
      setCurrentRating: (rating) => set({ currentRating: rating }),
      setCurrentAnswer: (answer) => set({ currentAnswer: answer }),

      // ── Navigation ────────────────────────────────────────────────────────
      goToNextCard: (timeSpentSeconds) => {
        const { cards, currentPhase, phaseCardIndices, currentRating, currentAnswer } = get()
        const currentCard = get().getCurrentCard()
        if (!currentCard || !cards) return

        const phaseCards = getPhaseCards(cards, currentPhase)
        const newIndex = (phaseCardIndices[currentPhase] + 1) % phaseCards.length

        const interaction = buildInteraction(
          currentCard,
          currentRating,
          'new_card',
          timeSpentSeconds,
          currentAnswer,
        )

        set({
          phaseCardIndices: { ...phaseCardIndices, [currentPhase]: newIndex },
          userInteractions: [...get().userInteractions, interaction],
          currentRating: 'none',
          currentAnswer: '',
        })
      },

      goToNextPhase: (timeSpentSeconds) => {
        const { currentPhase, phaseCardIndices, currentRating, currentAnswer } = get()
        const currentCard = get().getCurrentCard()
        if (!currentCard) return 'advanced'

        const phaseIdx = PHASE_ORDER.indexOf(currentPhase)
        const isLast = phaseIdx === PHASE_ORDER.length - 1

        const interaction = buildInteraction(
          currentCard,
          currentRating,
          isLast ? 'completed' : 'next_step',
          timeSpentSeconds,
          currentAnswer,
        )

        const newInteractions = [...get().userInteractions, interaction]

        if (isLast) {
          set({
            userInteractions: newInteractions,
            isCompleted: true,
            currentRating: 'none',
            currentAnswer: '',
          })
          return 'completed'
        }

        const nextPhase = PHASE_ORDER[phaseIdx + 1]
        set({
          currentPhase: nextPhase,
          phaseCardIndices: { ...phaseCardIndices, [nextPhase]: 0 },
          userInteractions: newInteractions,
          currentRating: 'none',
          currentAnswer: '',
        })
        return 'advanced'
      },

      // ── Getters ───────────────────────────────────────────────────────────
      getCurrentCard: () => {
        const { cards, currentPhase, phaseCardIndices } = get()
        if (!cards) return null
        const phaseCards = getPhaseCards(cards, currentPhase)
        if (phaseCards.length === 0) return null
        return phaseCards[phaseCardIndices[currentPhase]] ?? phaseCards[0]
      },

      getCurrentPhaseIndex: () => {
        return PHASE_ORDER.indexOf(get().currentPhase)
      },

      // ── Reset ─────────────────────────────────────────────────────────────
      reset: () =>
        set({
          sessionId: null,
          currentPhase: 'problem_focused',
          phaseCardIndices: { ...initialPhaseIndices },
          cards: null,
          userInteractions: [],
          isCompleted: false,
          currentRating: 'none',
          currentAnswer: '',
        }),
    }),
    {
      name: 'c2pct-session', // localStorage key
      partialize: (state) => ({
        sessionId: state.sessionId,
        currentPhase: state.currentPhase,
        phaseCardIndices: state.phaseCardIndices,
        cards: state.cards,
        userInteractions: state.userInteractions,
        isCompleted: state.isCompleted,
        // currentAnswer is intentionally NOT persisted — it resets on navigation
      }),
    },
  ),
)

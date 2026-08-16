'use client'

/**
 * Zustand session store — persisted to localStorage so a page refresh
 * doesn't lose the user's progress.
 *
 * Tracks:
 *  - session_id           anonymous UUID from the backend
 *  - currentPhase         which of the 7 C2PCT decks the user is in
 *  - phaseCardIndices     per-phase card index (so each phase cycles independently)
 *  - cards                full card deck from GET /api/cards
 *  - userInteractions     ordered list of all card interactions for submission
 *  - currentRating        like | dislike | none for the card currently shown
 *  - currentAnswer        the user's free-text answer for the card currently shown
 *  - aiFeedback           mock feedback from the coach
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
  ActionTakenEnum
} from '@/types'

// ─── Constants ─────────────────────────────────────────────────────────────────

export const PHASE_ORDER: CardPhase[] = [
  'understand',
  'decompose',
  'structure',
  'transfer_generalize',
  'communicate',
  'evaluate_improve',
  'metacognition',
]

export const PHASE_DECK_INFO: Record<CardPhase, { label: string; letter: string; color: string; desc: string }> = {
  understand: { label: 'Understand', letter: 'A', color: '#5B7C99', desc: 'Context, needs, actors, constraints' },
  decompose: { label: 'Decompose', letter: 'B', color: '#C98A3D', desc: 'Break the problem into parts' },
  structure: { label: 'Structure', letter: 'C', color: '#5C8A62', desc: 'Reasoning, planning, strategy' },
  transfer_generalize: { label: 'Transfer & Generalize', letter: 'D', color: '#8B5D8F', desc: 'Analogies and generalization' },
  communicate: { label: 'Communicate', letter: 'E', color: '#4C9A94', desc: 'Share and represent ideas' },
  evaluate_improve: { label: 'Evaluate & Improve', letter: 'F', color: '#B85C4A', desc: 'Validate, create, improve' },
  metacognition: { label: 'Metacognition', letter: 'G', color: '#5F5A8C', desc: 'Reflect on your own thinking' },
}

export const PHASE_LABELS: Record<CardPhase, string> = {
  understand: 'Understand',
  decompose: 'Decompose',
  structure: 'Structure',
  transfer_generalize: 'Transfer & Generalize',
  communicate: 'Communicate',
  evaluate_improve: 'Evaluate & Improve',
  metacognition: 'Metacognition',
}

export const PHASE_DESCRIPTIONS: Record<CardPhase, string> = {
  understand: 'Context, needs, actors, constraints',
  decompose: 'Break the problem into parts',
  structure: 'Reasoning, planning, strategy',
  transfer_generalize: 'Analogies and generalization',
  communicate: 'Share and represent ideas',
  evaluate_improve: 'Validate, create, improve',
  metacognition: 'Reflect on your own thinking',
}

// ─── Store types ──────────────────────────────────────────────────────────────

interface PhaseIndices {
  understand: number
  decompose: number
  structure: number
  transfer_generalize: number
  communicate: number
  evaluate_improve: number
  metacognition: number
}

interface SessionState {
  // State
  sessionId: string | null
  scenarioType: 'worst_case' | 'best_case' | null
  currentPhase: CardPhase
  phaseCardIndices: PhaseIndices
  cards: CardsGroupedByPhase | null
  userInteractions: CardInteraction[]
  isCompleted: boolean
  currentRating: RatingEnum
  currentAnswer: string
  currentQuestions: string        // Questions user typed for the current card
  aiFeedback: string | null

  // Evaluation data
  preConfidence: number | null    // 0-10 slider before session starts
  phaseEvaluations: { phase: CardPhase; perceived_difficulty: number }[]
  postConfidence: number | null
  postSatisfaction: number | null
  postCognitiveLoad: number | null
  transitionReflection: string | null

  // Actions
  setSession: (id: string, scenarioType?: 'worst_case' | 'best_case') => void
  setCards: (cards: CardsGroupedByPhase) => void
  setCurrentPhase: (phase: CardPhase) => void
  setCurrentRating: (rating: RatingEnum) => void
  setCurrentAnswer: (answer: string) => void
  setCurrentQuestions: (q: string) => void
  setAiFeedback: (feedback: string | null) => void
  setPreConfidence: (v: number) => void
  setTransitionReflection: (v: string) => void
  addPhaseEvaluation: (phase: CardPhase, difficulty: number) => void
  setPostEvaluation: (confidence: number, satisfaction: number, cognitiveLoad: number) => void
  addCustomCard: (phase: CardPhase, question: string, fosType: string | null) => void

  /** Helper to build an interaction for the coach API without advancing */
  buildCurrentInteraction: (actionTaken: ActionTakenEnum, timeSpentSeconds: number) => CardInteraction | null

  /** Record the current card interaction and advance to the next card in this phase. */
  goToNextCard: (timeSpentSeconds: number, skipInteraction?: boolean) => void
  goToPrevCard: () => void

  /**
   * Record the current card interaction and advance to the next phase.
   * Returns 'completed' if this was the last phase of best_case or regular session,
   * 'transition' if it was the last phase of worst_case, 'advanced' otherwise.
   */
  goToNextPhase: (timeSpentSeconds: number, skipInteraction?: boolean) => 'completed' | 'advanced' | 'transition'

  /** Start Round 2 (best_case) with a new session ID */
  startBestCaseRound: (newSessionId: string) => void

  /** Get the card currently being shown. */
  getCurrentCard: () => Card | null

  /** Set the index for a specific phase deck. */
  setPhaseCardIndex: (phase: CardPhase, index: number) => void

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
  userQuestions?: string,
  aiSynthesis?: string,
): CardInteraction {
  return {
    card_id: card.id,
    phase: card.phase,
    question_text: card.question_text,
    action: 'drawn',
    rating,
    action_taken: actionTaken,
    timestamp: new Date().toISOString(),
    time_spent_seconds: Math.max(0, Math.round(timeSpentSeconds)),
    user_answer: userAnswer.trim() !== '' ? userAnswer.trim() : null,
    user_questions: userQuestions?.trim() ? userQuestions.trim() : null,
    ai_synthesis: aiSynthesis?.trim() ? aiSynthesis.trim() : null,
  }
}

function mergeCards(existing: CardsGroupedByPhase | null, incoming: CardsGroupedByPhase): CardsGroupedByPhase {
  if (!existing) return incoming

  const merged: CardsGroupedByPhase = { ...incoming }

  for (const phase of PHASE_ORDER) {
    const baseCards = incoming[phase] ?? []
    const customCards = (existing[phase] ?? []).filter((card) => card.id.startsWith('custom-'))
    merged[phase] = [...baseCards, ...customCards]
  }

  return merged
}

// ─── Store ────────────────────────────────────────────────────────────────────

const initialPhaseIndices: PhaseIndices = {
  understand: 0,
  decompose: 0,
  structure: 0,
  transfer_generalize: 0,
  communicate: 0,
  evaluate_improve: 0,
  metacognition: 0,
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set, get) => ({
      // ── Initial state ──────────────────────────────────────────────────────
      sessionId: null,
      scenarioType: null,
      currentPhase: 'understand',
      phaseCardIndices: { ...initialPhaseIndices },
      cards: null,
      userInteractions: [],
      isCompleted: false,
      currentRating: 'none',
      currentAnswer: '',
      currentQuestions: '',
      aiFeedback: null,
      // Evaluation
      preConfidence: null,
      phaseEvaluations: [],
      postConfidence: null,
      postSatisfaction: null,
      postCognitiveLoad: null,
      transitionReflection: null,

      // ── Setters ───────────────────────────────────────────────────────────
      setSession: (id, scenarioType) => set({ sessionId: id, scenarioType: scenarioType || null }),
      setCards: (cards) => set((state) => ({ cards: mergeCards(state.cards, cards) })),
      setCurrentPhase: (phase) => set({ currentPhase: phase }),
      setCurrentRating: (rating) => set({ currentRating: rating }),
      setCurrentAnswer: (answer) => set({ currentAnswer: answer }),
      setCurrentQuestions: (q) => set({ currentQuestions: q }),
      setAiFeedback: (feedback) => set({ aiFeedback: feedback }),
      setPreConfidence: (v) => set({ preConfidence: v }),
      setTransitionReflection: (v) => set({ transitionReflection: v }),
      setPhaseCardIndex: (phase, index) =>
        set((state) => ({
          phaseCardIndices: { ...state.phaseCardIndices, [phase]: Math.max(0, Math.floor(index)) },
        })),
      addPhaseEvaluation: (phase, difficulty) =>
        set((s) => ({
          phaseEvaluations: [
            ...s.phaseEvaluations.filter((e) => e.phase !== phase),
            { phase, perceived_difficulty: difficulty },
          ],
        })),
      setPostEvaluation: (confidence, satisfaction, cognitiveLoad) =>
        set({ postConfidence: confidence, postSatisfaction: satisfaction, postCognitiveLoad: cognitiveLoad }),

      buildCurrentInteraction: (actionTaken, timeSpentSeconds) => {
        const { currentRating, currentAnswer, currentQuestions, aiFeedback } = get()
        const currentCard = get().getCurrentCard()
        if (!currentCard) return null
        return buildInteraction(currentCard, currentRating, actionTaken, timeSpentSeconds, currentAnswer, currentQuestions, aiFeedback || undefined)
      },

      // store/useSessionStore.ts

      addCustomCard: (phase, question, fosType) => {
        const trimmedQuestion = question.trim()
          if (!trimmedQuestion) return null

  let newCard: Card | null = null

  set((state) => {
    const cards = state.cards ?? {}
    const phaseCards = cards[phase] ?? []
    
    newCard = {
      id: crypto.randomUUID(),
      phase,
      question_text: trimmedQuestion,
      order_in_phase: phaseCards.length,
      fos_type: fosType,
    }

    return {
      cards: {
        ...cards,
        [phase]: [...phaseCards, newCard],
      },
    }
  })

  return newCard
},

      // ── Navigation ────────────────────────────────────────────────────────
      goToNextCard: (timeSpentSeconds, skipInteraction = false) => {
        const { cards, currentPhase, phaseCardIndices } = get()
        const interaction = skipInteraction ? null : get().buildCurrentInteraction('new_card', timeSpentSeconds)
        if (!cards) return

        const phaseCards = getPhaseCards(cards, currentPhase)
        if (phaseCards.length === 0) return
        const newIndex = ((phaseCardIndices[currentPhase] ?? 0) + 1) % phaseCards.length

        set({
          phaseCardIndices: { ...phaseCardIndices, [currentPhase]: newIndex },
          userInteractions: interaction ? [...get().userInteractions, interaction] : get().userInteractions,
          currentRating: 'none',
          currentAnswer: '',
          currentQuestions: '',
          aiFeedback: null,
        })
      },

      goToPrevCard: () => {
        const { cards, currentPhase, phaseCardIndices } = get()
        if (!cards) return
        const phaseCards = getPhaseCards(cards, currentPhase)
        if (phaseCards.length === 0) return
        const curr = phaseCardIndices[currentPhase] ?? 0
        const prevIndex = (curr - 1 + phaseCards.length) % phaseCards.length

        set({
          phaseCardIndices: { ...phaseCardIndices, [currentPhase]: prevIndex },
          currentRating: 'none',
          currentAnswer: '',
          currentQuestions: '',
          aiFeedback: null,
        })
      },

      goToNextPhase: (timeSpentSeconds, skipInteraction = false) => {
        const { currentPhase, phaseCardIndices } = get()
        const phaseIdx = PHASE_ORDER.indexOf(currentPhase)
        const isLast = phaseIdx === PHASE_ORDER.length - 1

        let interaction = null
        if (!skipInteraction) {
          interaction = get().buildCurrentInteraction(isLast ? 'completed' : 'next_step', timeSpentSeconds)
          if (!interaction) return 'advanced'
        }

        const newInteractions = skipInteraction ? get().userInteractions : [...get().userInteractions, interaction!]

        if (isLast) {
          const isTransition = get().scenarioType === 'worst_case'
          set({
            userInteractions: newInteractions,
            isCompleted: !isTransition,
            currentRating: 'none',
            currentAnswer: '',
            currentQuestions: '',
            aiFeedback: null,
          })
          return isTransition ? 'transition' : 'completed'
        }

        const nextPhase = PHASE_ORDER[phaseIdx + 1]
        set({
          currentPhase: nextPhase,
          phaseCardIndices: { ...phaseCardIndices, [nextPhase]: 0 },
          userInteractions: newInteractions,
          currentRating: 'none',
          currentAnswer: '',
          currentQuestions: '',
          aiFeedback: null,
        })
        return 'advanced'
      },

      startBestCaseRound: (newSessionId) => {
        set({
          sessionId: newSessionId,
          scenarioType: 'best_case',
          currentPhase: 'understand',
          phaseCardIndices: { ...initialPhaseIndices },
          userInteractions: [],
          phaseEvaluations: [],
          isCompleted: false,
          currentRating: 'none',
          currentAnswer: '',
          currentQuestions: '',
          aiFeedback: null,
        })
      },

      // ── Getters ───────────────────────────────────────────────────────────
      getCurrentCard: () => {
        const { cards, currentPhase, phaseCardIndices } = get()
        if (!cards) return null
        const phaseCards = getPhaseCards(cards, currentPhase)
        if (phaseCards.length === 0) return null
        const idx = phaseCardIndices[currentPhase] ?? 0
        return phaseCards[idx % phaseCards.length] ?? null
      },

      getCurrentPhaseIndex: () => {
        return PHASE_ORDER.indexOf(get().currentPhase)
      },

      // ── Reset ─────────────────────────────────────────────────────────────
      reset: () =>
        set({
          sessionId: null,
          currentPhase: 'understand',
          phaseCardIndices: { ...initialPhaseIndices },
          cards: null,
          userInteractions: [],
          isCompleted: false,
          currentRating: 'none',
          currentAnswer: '',
          currentQuestions: '',
          aiFeedback: null,
          preConfidence: null,
          phaseEvaluations: [],
          postConfidence: null,
          postSatisfaction: null,
          postCognitiveLoad: null,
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
        // currentAnswer and aiFeedback intentionally NOT persisted
      }),
    },
  ),
)

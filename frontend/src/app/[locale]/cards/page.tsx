'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { AnimatePresence, motion } from 'framer-motion'
import { getFacilitatorMessage, startAgentConversation, fetchCards, completeSession, createSession } from '@/lib/api'
import { useAudioRecorder } from '@/lib/useAudioRecorder'
import { useAuthStore } from '@/store/useAuthStore'
import FacilitatorModal from '@/components/chat/FacilitatorModal'
import CoachMenu from '@/components/chat/CoachMenu'
import AgentResponseDrawer, { AgentRoleType } from '@/components/chat/AgentResponseDrawer'
import {
  PHASE_DECK_INFO,
  PHASE_ORDER,
  useSessionStore,
} from '@/store/useSessionStore'

function RatingPill({
  active,
  disabled,
  label,
  emoji,
  activeColor,
  onClick,
}: {
  active: boolean
  disabled: boolean
  label: string
  emoji: string
  activeColor: string
  onClick: () => void
}) {
  return (
    <motion.button
      whileHover={disabled ? undefined : { scale: 1.04 }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className="flex flex-col items-center gap-1.5 rounded-[18px] border px-4 py-3 transition-all"
      style={{
        background: active ? `${activeColor}16` : 'var(--paper)',
        borderColor: active ? activeColor : 'var(--line)',
        color: active ? activeColor : 'var(--ink-soft)',
        boxShadow: active ? `0 0 18px ${activeColor}26` : 'none',
        opacity: disabled && !active ? 0.6 : 1,
      }}
    >
      <span className="text-[22px] leading-none">{emoji}</span>
      <span className="text-xs font-semibold">{label}</span>
    </motion.button>
  )
}

function ArrowIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d={direction === 'left' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default function CardsPage() {
  const t = useTranslations('cards')
  const tNav = useTranslations('nav')
  const locale = useLocale()
  const router = useRouter()

  const {
    sessionId,
    currentPhase,
    phaseCardIndices,
    cards,
    userInteractions,
    currentRating,
    currentAnswer,
    currentQuestions,
    preConfidence,
    isCompleted,
    scenarioType,
    transitionReflection,
    startBestCaseRound,
    setCards,
    setCurrentPhase,
    setCurrentRating,
    setCurrentAnswer,
    setCurrentQuestions,
    setPreConfidence,
    setTransitionReflection,
    setPhaseCardIndex,
    addPhaseEvaluation,
    addCustomCard,
    goToNextPhase,
    getCurrentCard,
    getCurrentPhaseIndex,
  } = useSessionStore()

  const { isAuthenticated, token, user } = useAuthStore()
  const { isRecording, isUploading, startRecording, stopRecording, error: audioError } = useAudioRecorder(sessionId)

  const [isFacilitatorOpen, setIsFacilitatorOpen] = useState(false)
  const [facilitatorContent, setFacilitatorContent] = useState('')
  const [isCoachMenuOpen, setIsCoachMenuOpen] = useState(false)
  const [isResponseDrawerOpen, setIsResponseDrawerOpen] = useState(false)
  const [responseAgentType, setResponseAgentType] = useState<AgentRoleType>(null)
  // Conversation state
  const [conversationId, setConversationId] = useState('')
  const [initialAgentMessage, setInitialAgentMessage] = useState('')
  const [agentLoading, setAgentLoading] = useState(false)

  const [loadingCards, setLoadingCards] = useState(!cards)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showPreEval, setShowPreEval] = useState(false)
  const [showTransition, setShowTransition] = useState(false)
  const [tempPreConfidence, setTempPreConfidence] = useState(5)
  const [showPhaseEval, setShowPhaseEval] = useState(false)
  const [phaseDifficulty, setPhaseDifficulty] = useState(5)
  const [cardDirection, setCardDirection] = useState<1 | -1>(1)
  const [dragging, setDragging] = useState(false)
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 })
  const [customQuestion, setCustomQuestion] = useState('')
  const [isHydrated, setIsHydrated] = useState(false)

  // ── Persistent input map state per card ────────────────────────────────────
  const [cardInputs, setCardInputs] = useState<
    Record<string, { answer: string; questions: string; rating: 'none' | 'like' | 'dislike' }>
  >({})

  useEffect(() => {
    setIsHydrated(true)
  }, [])

  const timerRef = useRef(0)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const dragRef = useRef<{ startX: number; startY: number; pointerId: number | null }>({
    startX: 0,
    startY: 0,
    pointerId: null,
  })

  const startTimer = useCallback(() => {
    timerRef.current = 0
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
    }
    intervalRef.current = setInterval(() => {
      timerRef.current += 1
    }, 1000)
  }, [])

  const stopTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    return timerRef.current
  }, [])

  useEffect(() => {
    if (!isHydrated) return
    if (!sessionId && !isCompleted) {
      router.replace(`/${locale}`)
      return
    }
    if (isCompleted) {
      router.replace(`/${locale}/complete`)
    }
  }, [sessionId, isCompleted, router, locale])

  // Trigger Facilitator on phase change
  useEffect(() => {
    if (!isHydrated || !sessionId || !currentPhase) return
    if (showPreEval || showPhaseEval || showTransition) return

    async function triggerFacilitator() {
      setAgentLoading(true)
      setIsFacilitatorOpen(true)
      try {
        const res = await getFacilitatorMessage(sessionId!, currentPhase)
        setFacilitatorContent(res.message)
      } catch (err) {
        console.error(err)
        setFacilitatorContent("Bienvenue dans cette nouvelle phase. Prenez le temps d'analyser la situation.")
      } finally {
        setAgentLoading(false)
      }
    }
    triggerFacilitator()
  }, [currentPhase, isHydrated, sessionId, showPreEval, showPhaseEval, showTransition])

  useEffect(() => {
    if (!cards) {
      fetchCards(user?.discipline || undefined)
        .then((response) => {
          setCards(response)
          setLoadingCards(false)
        })
        .catch(() => {
          setError('Failed to load cards. Is the backend running?')
          setLoadingCards(false)
        })
    } else {
      setLoadingCards(false)
    }
  }, [cards, setCards, user?.discipline])

  const currentCard = getCurrentCard()
  const currentPhaseIndex = getCurrentPhaseIndex()
  const phaseCards = cards?.[currentPhase] ?? []
  const phaseInfo = PHASE_DECK_INFO[currentPhase]
  const currentCardNumber = (phaseCardIndices[currentPhase] ?? 0) + 1
  const seenInPhase = currentCardNumber

  // Sync inputs from persistent cardInputs when current card changes
  useEffect(() => {
    if (!currentCard) return
    const saved = cardInputs[currentCard.id]
    if (saved) {
      setCurrentAnswer(saved.answer)
      setCurrentQuestions(saved.questions)
      setCurrentRating(saved.rating)
    } else {
      setCurrentAnswer('')
      setCurrentQuestions('')
      setCurrentRating('none')
    }
  }, [currentCard?.id])

  // Helper to update persistent input store
  const updateCardInput = (ans: string, q: string, r: 'none' | 'like' | 'dislike') => {
    if (!currentCard) return
    setCardInputs((prev) => ({
      ...prev,
      [currentCard.id]: { answer: ans, questions: q, rating: r },
    }))
  }

  const handleAnswerChange = (val: string) => {
    setCurrentAnswer(val)
    updateCardInput(val, currentQuestions, currentRating)
  }

  const handleQuestionsChange = (val: string) => {
    setCurrentQuestions(val)
    updateCardInput(currentAnswer, val, currentRating)
  }

  const handleRatingChange = (r: 'none' | 'like' | 'dislike') => {
    const nextRating = currentRating === r ? 'none' : r
    setCurrentRating(nextRating)
    updateCardInput(currentAnswer, currentQuestions, nextRating)
  }

  const isInputValid = currentRating !== 'none' && currentAnswer.trim() !== ''

  useEffect(() => {
    if (!currentCard) return
    if (showPreEval || showPhaseEval || showTransition) return
    startTimer()
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [currentCard?.id, showPreEval, showPhaseEval, startTimer])

  useEffect(() => {
    setDragOffset({ x: 0, y: 0 })
    setDragging(false)
  }, [currentCard?.id])

  useEffect(() => {
    if (
      preConfidence === null &&
      currentPhaseIndex === 0 &&
      (phaseCardIndices[currentPhase] ?? 0) === 0 &&
      cards
    ) {
      setShowPreEval(true)
    }
  }, [preConfidence, currentPhaseIndex, currentPhase, phaseCardIndices, cards])

  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [])

  if (!isHydrated || !sessionId || isCompleted) {
    return null
  }

  async function handleCoachStrategy(strategyName: string) {
    if (!token || !currentCard) return
    setAgentLoading(true)
    setResponseAgentType('coach')
    setIsCoachMenuOpen(false)
    try {
      const { conversation_id, message } = await startAgentConversation(
        token,
        'coach',
        currentPhase,
        { strategy_name: strategyName, user_answer: currentAnswer || '' },
        sessionId ?? undefined,
      )
      setConversationId(conversation_id)
      setInitialAgentMessage(message)
      setIsResponseDrawerOpen(true)
    } catch (err) {
      console.error(err)
      setInitialAgentMessage("Désolé, je n'ai pas pu démarrer la session de coaching pour le moment.")
      setConversationId('error')
      setIsResponseDrawerOpen(true)
    } finally {
      setAgentLoading(false)
    }
  }

  async function handleEnlightenMe() {
    if (!token || !currentCard) return
    setAgentLoading(true)
    setResponseAgentType('creativity')
    try {
      const { conversation_id, message } = await startAgentConversation(
        token,
        'creativity',
        currentPhase,
        { card_text: currentCard.question_text },
        sessionId ?? undefined,
      )
      setConversationId(conversation_id)
      setInitialAgentMessage(message)
      setIsResponseDrawerOpen(true)
    } catch (err) {
      console.error(err)
      setInitialAgentMessage("Désolé, je n'ai pas pu démarrer la session créativité pour le moment.")
      setConversationId('error')
      setIsResponseDrawerOpen(true)
    } finally {
      setAgentLoading(false)
    }
  }

  function handleNewCard() {
    setCardDirection(1)
    setDragOffset({ x: 0, y: 0 })
    const nextIndex = ((phaseCardIndices[currentPhase] ?? 0) + 1) % (phaseCards.length || 1)
    setPhaseCardIndex(currentPhase, nextIndex)
    setError(null)
  }

  function handlePrevCard() {
    setCardDirection(-1)
    setDragOffset({ x: 0, y: 0 })
    const prevIndex = (phaseCardIndices[currentPhase] ?? 0) - 1
    const targetIndex = prevIndex >= 0 ? prevIndex : Math.max(0, phaseCards.length - 1)
    setPhaseCardIndex(currentPhase, targetIndex)
    setError(null)
  }

  function handleShuffleDeck() {
    if (phaseCards.length === 0) return
    const nextIndex = Math.floor(Math.random() * phaseCards.length)
    setPhaseCardIndex(currentPhase, nextIndex)
    setCardDirection(Math.random() > 0.5 ? 1 : -1)
    setError(null)
  }

  function handleAddCustomCard() {
    if (!customQuestion.trim()) return
    const nextIndex = phaseCards.length
    addCustomCard(currentPhase, customQuestion, user?.discipline || null)
    setCustomQuestion('')
    setPhaseCardIndex(currentPhase, nextIndex)
    setCardDirection(1)
    setError(null)
  }

  function switchPhase(phase: (typeof PHASE_ORDER)[number]) {
    const nextIndex = PHASE_ORDER.indexOf(phase)
    stopTimer()
    setCurrentPhase(phase)
    setPhaseCardIndex(phase, 0)
    setCardDirection(nextIndex < currentPhaseIndex ? -1 : 1)
    setError(null)
  }

  function handleNextStep() {
    if (!isInputValid) {
      setError(t('validation'))
      return
    }

    const newInteractions = Object.entries(cardInputs)
      .filter(([_, input]) => input.answer.trim() !== '' && input.rating !== 'none')
      .map(([cardId, input]) => {
        const cardObj = phaseCards.find((c) => c.id === cardId) || currentCard
        return {
          card_id: String(cardId),
          phase: currentPhase,
          question_text: cardObj ? cardObj.question_text : '',
          user_answer: input.answer,
          user_questions: input.questions || '',
          rating: input.rating,
          timestamp: new Date().toISOString(),
        }
      })

    if (newInteractions.length > 0) {
      useSessionStore.setState((state) => ({
        userInteractions: [
          ...state.userInteractions.filter(
            (existing) => !newInteractions.some((ni) => ni.card_id === existing.card_id)
          ),
          ...newInteractions,
        ],
      }))
    }

    setShowPhaseEval(true)
  }

  function submitPhaseEval() {
    setSubmitting(true)
    addPhaseEvaluation(currentPhase, phaseDifficulty)
    setShowPhaseEval(false)
    setPhaseDifficulty(5)

    const elapsed = stopTimer()
    setCardDirection(-1)
    const result = goToNextPhase(elapsed)

    if (result === 'transition') {
      setShowTransition(true)
    } else if (result === 'completed') {
      useSessionStore.setState({ isCompleted: true })
      router.push(`/${locale}/complete`)
    }
    setError(null)
    setSubmitting(false)
  }

// src/app/[locale]/cards/page.tsx
async function handleStartBestCaseRound() {
  if (!sessionId) return
  setSubmitting(true)
  setError(null)

  try {
    const cleanInteractions = userInteractions.map((item, index) => ({
      ...item,
      user_questions: item.user_questions || '',
      // Ensure action_taken is a valid ActionTakenEnum string
      action_taken: item.action_taken || (index === userInteractions.length - 1 ? 'completed' : 'next_step'),
      time_spent_seconds: item.time_spent_seconds ?? 0,
    }))

    await completeSession(
      sessionId,
      cleanInteractions,
      useSessionStore.getState().phaseEvaluations,
      { 
        post_confidence: preConfidence ?? 5, 
        post_satisfaction: 5, 
        post_cognitive_load: 5, 
        transition_reflection: transitionReflection?.trim() || null 
      }
    )

    const newSessionRes = await createSession(preConfidence ?? undefined, 'best_case', token)
    startBestCaseRound(newSessionRes.session_id)
    setShowTransition(false)
    setShowPreEval(true)
  } catch (e: any) {
    console.error('Failed to complete session:', e)
    setError(e?.response?.data?.detail || e?.message || 'Failed to start Round 2. Please try again.')
  } finally {
    setSubmitting(false)
  }
}
  function closePreEval() {
    setPreConfidence(tempPreConfidence)
    setShowPreEval(false)
    startTimer()
  }

  const panelInitial = { x: cardDirection * 80, opacity: 0, scale: 0.96 }
  const panelAnimate = {
    x: dragging ? dragOffset.x : 0,
    y: dragging ? dragOffset.y * 0.35 : 0,
    rotate: dragging ? Math.max(-14, Math.min(14, dragOffset.x * 0.06)) - 1 : -1,
    opacity: 1,
    scale: 1,
  }
  const panelExit = { x: cardDirection * -80, opacity: 0, scale: 0.96 }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>) {
    const target = event.target as HTMLElement
    if (target.closest('button') || target.closest('input') || target.closest('textarea') || target.closest('select')) {
      return
    }

    setDragging(true)
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (!dragging) return
    setDragOffset({
      x: event.clientX - dragRef.current.startX,
      y: event.clientY - dragRef.current.startY,
    })
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLElement>) {
    if (!dragging) return
    const deltaX = event.clientX - dragRef.current.startX
    const threshold = 90
    setDragging(false)
    setDragOffset({ x: 0, y: 0 })

    if (Math.abs(deltaX) < threshold) return

    if (deltaX > 0) {
      handlePrevCard()
    } else {
      handleNewCard()
    }
  }

  if (loadingCards || !currentCard) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6" style={{ background: 'var(--cream)' }}>
        <motion.div
          className="flex flex-col items-center gap-4"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <motion.div
            className="h-12 w-12 rounded-full border-2"
            style={{ borderColor: `${phaseInfo.color} transparent transparent transparent` }}
            animate={{ rotate: 360 }}
            transition={{ duration: 0.85, repeat: Infinity, ease: 'linear' }}
          />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {t('loading')}
          </p>
        </motion.div>
      </div>
    )
  }

  if (showPreEval) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ background: 'var(--cream)' }}>
        <motion.div
          className="w-full max-w-md rounded-[28px] border bg-[var(--paper)] p-8 shadow-[var(--shadow)]"
          style={{ borderColor: 'var(--line)' }}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="mb-4 text-center text-[42px]">🏁</div>
          <h2 className="mb-3 text-center text-[28px]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
            {t('pre_eval_title', { fallback: 'Avant de commencer' })}
          </h2>
          
          <div className="mb-6 rounded-xl p-4 text-sm text-center leading-[1.6]" style={{ background: 'var(--cream)', border: '1px solid var(--line-soft)', color: 'var(--text-primary)' }}>
            <strong>{t('current_goal_label', { fallback: 'Objectif actuel :' })}</strong><br />
            {scenarioType === 'worst_case' 
              ? t('pre_eval_goal_worst', { fallback: 'Créez la PIRE solution possible.' })
              : t('pre_eval_goal_best', { fallback: 'Créez la MEILLEURE solution possible.' })}
          </div>

          <p className="mb-8 text-center text-sm leading-[1.6]" style={{ color: 'var(--text-secondary)' }}>
            {t('pre_eval_confidence', { fallback: 'Sur une échelle de 0 à 10, quel est votre niveau de confiance pour aborder ce défi ?' })}
          </p>
          <div className="mb-8">
            <input
              type="range"
              min="0"
              max="10"
              step="1"
              value={tempPreConfidence}
              onChange={(event) => setTempPreConfidence(Number(event.target.value))}
              className="w-full"
              style={{ accentColor: phaseInfo.color }}
            />
            <div className="mt-2 flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              <span>0 (Faible)</span>
              <span className="text-base" style={{ color: 'var(--text-primary)' }}>{tempPreConfidence}</span>
              <span>10 (Élevée)</span>
            </div>
          </div>
          <button
            onClick={closePreEval}
            className="w-full rounded-full px-6 py-3.5 text-sm font-semibold text-white"
            style={{ background: 'var(--ink)', boxShadow: '0 4px 14px rgba(44,38,32,0.18)', fontFamily: 'var(--font-display)' }}
          >
            Démarrer la session
          </button>
        </motion.div>
      </div>
    )
  }

  if (showPhaseEval) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ background: 'var(--cream)' }}>
        <motion.div
          className="w-full max-w-md rounded-[28px] border bg-[var(--paper)] p-8 shadow-[var(--shadow)]"
          style={{ borderColor: phaseInfo.color }}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <div className="mb-4 text-center text-[42px]" style={{ color: phaseInfo.color }}>{phaseInfo.letter}</div>
          <h2 className="mb-2 text-center text-[28px]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
            Fin de la phase {phaseInfo.label}
          </h2>
          <p className="mb-8 text-center text-sm leading-[1.6]" style={{ color: 'var(--text-secondary)' }}>
            Comment évaluez-vous la difficulté de cette phase ? (0 = très facile, 10 = très difficile)
          </p>
          <div className="mb-8">
            <input
              type="range"
              min="0"
              max="10"
              step="1"
              value={phaseDifficulty}
              onChange={(event) => setPhaseDifficulty(Number(event.target.value))}
              className="w-full"
              style={{ accentColor: phaseInfo.color }}
            />
            <div className="mt-2 flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              <span>0 (Facile)</span>
              <span className="text-base" style={{ color: phaseInfo.color }}>{phaseDifficulty}</span>
              <span>10 (Difficile)</span>
            </div>
          </div>
          <button
            onClick={submitPhaseEval}
            disabled={submitting}
            className="w-full rounded-full px-6 py-3.5 text-sm font-semibold text-white disabled:opacity-60"
            style={{ background: phaseInfo.color, boxShadow: `0 4px 14px ${phaseInfo.color}40`, fontFamily: 'var(--font-display)' }}
          >
            Continuer
          </button>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--cream)', color: 'var(--text-primary)' }}>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{ background: `radial-gradient(ellipse 70% 50% at 50% 0%, ${phaseInfo.color}18, transparent 60%), var(--cream)` }}
      />

      <header className="sticky top-0 z-30 border-b" style={{ background: 'rgba(248,243,233,0.88)', backdropFilter: 'blur(12px)', borderColor: 'var(--line-soft)' }}>
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-5 py-4 sm:px-7">
          <button
            onClick={() => router.push(isAuthenticated ? `/${locale}/dashboard` : `/${locale}`)}
            className="flex items-center gap-2 text-sm font-semibold"
            style={{ color: 'var(--ink-soft)' }}
          >
            <ArrowIcon direction="left" />
            <span>{tNav('back')}</span>
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            {audioError && <span className="hidden text-xs text-red-500 sm:inline">{audioError}</span>}
            {isUploading && <span className="hidden text-xs" style={{ color: 'var(--ink-soft)' }}>Envoi audio...</span>}
            <button
              onClick={isRecording ? stopRecording : startRecording}
              className="rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors"
              style={{
                background: isRecording ? 'rgba(239,68,68,0.1)' : 'var(--paper)',
                color: isRecording ? '#ef4444' : 'var(--ink-soft)',
                borderColor: isRecording ? 'rgba(239,68,68,0.35)' : 'var(--line)',
              }}
            >
              {isRecording ? <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" /> Stop Rec</span> : '🎙️ Rec'}
            </button>
            <span className="rounded-full border px-3 py-1.5 text-xs font-semibold" style={{ background: 'var(--paper)', color: 'var(--ink-soft)', borderColor: 'var(--line)' }}>
              {tNav(userInteractions.length === 1 ? 'interactions' : 'interactions_plural', { count: userInteractions.length })}
            </span>
          </div>
        </div>
      </header>

      {/* ── Transition Screen ───────────────────────────────────────────── */}
      {showTransition && (
        <div className="flex flex-1 items-center justify-center p-5">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-md rounded-[32px] border p-8"
            style={{ background: 'var(--paper)', borderColor: 'var(--line-soft)', boxShadow: '0 12px 40px rgba(0,0,0,0.04)' }}
          >
            <div className="mb-6 flex justify-center">
              <span className="text-4xl">🔄</span>
            </div>
            <h1 className="mb-3 text-center text-xl font-bold">{t('transition_title')}</h1>
            <p className="mb-6 text-center text-[15px] leading-relaxed opacity-70">
              {t('transition_desc')}
            </p>

            <textarea
              value={transitionReflection || ''}
              onChange={(e) => setTransitionReflection(e.target.value)}
              className="mb-6 w-full resize-none rounded-xl border p-4 text-[15px] transition-all focus:outline-none"
              rows={5}
              placeholder={t('transition_placeholder')}
              style={{
                background: 'var(--cream)',
                borderColor: 'var(--line)',
                color: 'var(--text-primary)',
              }}
            />

            {error && <div className="mb-4 text-center text-sm text-red-500">{error}</div>}

            <button
              onClick={handleStartBestCaseRound}
              disabled={submitting || !transitionReflection?.trim()}
              className="w-full rounded-2xl py-3.5 text-[15px] font-bold text-white transition-all hover:opacity-90 disabled:opacity-50"
              style={{ background: 'var(--ink)' }}
            >
              {submitting ? '...' : t('start_round_2')}
            </button>
          </motion.div>
        </div>
      )}

      {/* ── Main Application Render ────────────────────────────────────────── */}
      {!showTransition && (
        <>
          {/* C2PCT Phase Progress Bar */}
          <div className="sticky top-[57px] z-20 border-b" style={{ background: 'rgba(248,243,233,0.92)', backdropFilter: 'blur(8px)', borderColor: 'var(--line-soft)' }}>
            <div className="mx-auto max-w-[1280px] px-5 py-2.5 sm:px-7">
              <div className="flex items-center gap-1">
                {PHASE_ORDER.map((phase, i) => {
                  const done = i < currentPhaseIndex
                  const active = i === currentPhaseIndex
                  const color = PHASE_DECK_INFO[phase].color
                  return (
                    <div key={phase} className="flex-1 flex flex-col items-center gap-1">
                      <div
                        className="w-full rounded-full transition-all duration-500"
                        style={{
                          height: active ? 6 : 4,
                          background: done ? color : active ? color : 'var(--line)',
                          opacity: done ? 0.7 : active ? 1 : 0.25,
                          boxShadow: active ? `0 0 8px ${color}50` : 'none',
                        }}
                      />
                      <span
                        className="hidden sm:block text-[10px] font-bold transition-all"
                        style={{
                          color: done || active ? color : 'var(--ink-soft)',
                          opacity: done || active ? 1 : 0.4,
                        }}
                      >
                        {PHASE_DECK_INFO[phase].letter}
                      </span>
                    </div>
                  )
                })}
              </div>
              <div className="mt-1 text-center">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--ink-soft)' }}>
                  {currentPhaseIndex + 1} / {PHASE_ORDER.length}
                </span>
              </div>
            </div>
          </div>

          <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 py-6 sm:px-7">
            {/* Phase Selector Pills */}
            <div className="mb-6 flex flex-wrap justify-center gap-2">
              {PHASE_ORDER.map((phase, index) => {
                const deck = PHASE_DECK_INFO[phase]
                const active = phase === currentPhase
                const done = index < currentPhaseIndex
                const locked = index > currentPhaseIndex

                return (
                  <button
                    key={phase}
                    onClick={() => !locked && switchPhase(phase)}
                    disabled={locked}
                    className="rounded-full border px-3.5 py-2 text-[12.5px] font-bold transition-transform disabled:cursor-not-allowed"
                    style={{
                      background: active ? deck.color : 'var(--paper)',
                      color: active ? 'var(--cream)' : done ? deck.color : 'var(--ink-soft)',
                      borderColor: active ? deck.color : 'var(--line)',
                      opacity: locked ? 0.35 : 1,
                    }}
                  >
                    {done ? '✓ ' : locked ? '🔒 ' : ''}{deck.letter} · {deck.label}
                  </button>
                )
              })}
            </div>

            {/* Phase Instruction Banner */}
            <motion.div
              key={`instr-${currentPhase}`}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="mb-6 w-full rounded-2xl px-5 py-3 text-center"
              style={{ background: `${phaseInfo.color}0d`, border: `1px solid ${phaseInfo.color}22` }}
            >
              <p className="text-[13.5px] leading-[1.55]" style={{ color: phaseInfo.color }}>
                {t(`phase_instruction_${currentPhase}`)}
              </p>
            </motion.div>

            {/* Side-By-Side Layout Grid */}
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              {/* ── LEFT COLUMN: Cards & Deck Controls (5 cols) ── */}
              <div className="flex flex-col items-center lg:col-span-5">
                <div className="mb-3 flex w-full max-w-[400px] items-center justify-between gap-4 px-1">
                  <span className="text-xs font-bold uppercase tracking-[0.08em]" style={{ color: phaseInfo.color }}>
                    {phaseInfo.letter} {PHASE_DECK_INFO[currentPhase].label}
                  </span>
                  <span className="text-xs font-semibold" style={{ color: 'var(--ink-soft)' }}>
                    {t('card_count', { current: seenInPhase, total: phaseCards.length })}
                  </span>
                </div>

                <div className="draw-hint mb-4 inline-flex items-center gap-2 rounded-full px-4 py-1 text-[11px] font-bold uppercase tracking-[0.08em]" style={{ background: 'rgba(44,38,32,0.04)', color: 'var(--ink-soft)' }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: phaseInfo.color }} />
                  <span>{t('draw_hint')}</span>
                </div>

                <div className="card-stack relative flex min-h-[440px] w-full max-w-[400px] items-center justify-center" style={{ perspective: '1000px', touchAction: 'none' }}>
                  <div className="card-stack-bg layer-2 absolute inset-0 rounded-[26px] border shadow-sm" style={{ background: 'var(--paper)', borderColor: 'var(--line)', transform: 'translateY(12px) scale(0.94)', opacity: 0.5 }} />
                  <div className="card-stack-bg layer-1 absolute inset-0 rounded-[26px] border shadow-sm" style={{ background: 'var(--paper)', borderColor: 'var(--line)', transform: 'translateY(6px) scale(0.97)', opacity: 0.8 }} />

                  <AnimatePresence mode="wait" custom={cardDirection}>
                    <motion.article
                      key={currentCard.id}
                      custom={cardDirection}
                      initial={panelInitial}
                      animate={panelAnimate}
                      exit={panelExit}
                      transition={dragging ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 28 }}
                      className="relative z-[3] flex min-h-[440px] w-full flex-col justify-between overflow-hidden rounded-[26px] border bg-[var(--paper)] px-7 py-7 shadow-[0_16px_36px_-12px_rgba(44,38,32,0.22),var(--shadow)] sm:px-8"
                      style={{ borderColor: 'var(--line)', cursor: dragging ? 'grabbing' : 'grab', userSelect: 'none', willChange: 'transform,opacity' }}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerEnd}
                      onPointerCancel={handlePointerEnd}
                    >
                      <div aria-hidden className="absolute left-0 right-0 top-0 h-[7px]" style={{ background: phaseInfo.color }} />

                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-[9px] text-[15px] font-semibold text-white" style={{ background: phaseInfo.color, fontFamily: 'var(--font-display)' }}>
                            {phaseInfo.letter}
                          </span>
                          <div>
                            <div className="text-[13px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--ink-soft)' }}>
                              {phaseInfo.label}
                            </div>
                            <div className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>
                              {phaseInfo.desc}
                            </div>
                          </div>
                        </div>
                        <span className="rounded-full px-3 py-1 text-[12px] font-bold" style={{ background: 'var(--line-soft)', color: 'var(--ink-soft)' }}>
                          {t('card_count', { current: currentCardNumber, total: phaseCards.length })}
                        </span>
                      </div>

                      <div className="relative mb-4 flex-1">
                        <div aria-hidden className="absolute right-0 top-0 h-32 w-32 rounded-full opacity-20" style={{ background: `radial-gradient(circle at top right, ${phaseInfo.color}, transparent 70%)` }} />
                        <div className="flex items-start justify-between gap-4">
                          <div className="relative text-[clamp(20px,2.6vw,26px)] leading-[1.35] tracking-[-0.01em]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                            {currentCard.question_text}
                          </div>
                          <button
                            onClick={handleEnlightenMe}
                            className="flex-shrink-0 flex items-center justify-center w-11 h-11 rounded-full bg-orange-100 text-orange-500 hover:bg-orange-200 hover:scale-105 transition-transform shadow-sm"
                            title="Éclairez-moi (Agent Créativité)"
                          >
                            <span className="text-xl">💡</span>
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
                        <div className="text-[12.5px] leading-[1.5]" style={{ color: 'var(--ink-soft)' }}>
                          <b style={{ color: 'var(--text-primary)' }}>{t('strategy_label')}</b> {phaseInfo.desc}
                        </div>
                      </div>
                    </motion.article>
                  </AnimatePresence>
                </div>

                {/* Deck Nav Controls */}
                <div className="mt-5 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={handlePrevCard}
                    className="flex h-12 w-12 items-center justify-center rounded-full border bg-[var(--paper)] shadow-[var(--shadow)] transition-colors hover:bg-[var(--ink)] hover:text-[var(--cream)]"
                    style={{ borderColor: 'var(--line)' }}
                    title="Previous card"
                  >
                    <ArrowIcon direction="left" />
                  </button>
                  <button
                    type="button"
                    onClick={handleShuffleDeck}
                    className="rounded-full border px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-[var(--ink)] hover:text-[var(--cream)]"
                    style={{ background: 'var(--paper)', borderColor: 'var(--line)', color: 'var(--ink)' }}
                  >
                    {t('shuffle_btn')}
                  </button>
                  <button
                    type="button"
                    onClick={handleNewCard}
                    className="flex h-12 w-12 items-center justify-center rounded-full border bg-[var(--paper)] shadow-[var(--shadow)] transition-colors hover:bg-[var(--ink)] hover:text-[var(--cream)]"
                    style={{ borderColor: 'var(--line)' }}
                    title="Next card"
                  >
                    <ArrowIcon direction="right" />
                  </button>
                </div>
              </div>

              {/* ── RIGHT COLUMN: Reflection and Input Space (7 cols) ── */}
              <div className="flex flex-col gap-6 lg:col-span-7">
                <div className="rounded-[20px] border bg-[var(--paper)] p-6 shadow-[var(--shadow)]" style={{ borderColor: 'var(--line)' }}>
                  <div className="mb-4 text-[12px] font-bold uppercase tracking-[0.08em]" style={{ color: 'var(--ink-soft)' }}>
                    {t('workbench_title')}
                  </div>

                  <label className="mb-2 block text-[12px] font-bold uppercase tracking-[0.08em]" style={{ color: 'var(--ink-soft)' }}>
                    {t('answer_label')}
                  </label>
                  <textarea
                    id="answer-input"
                    value={currentAnswer}
                    onChange={(e) => handleAnswerChange(e.target.value)}
                    placeholder={t('answer_placeholder')}
                    disabled={submitting}
                    className="min-h-[110px] w-full resize-y rounded-[14px] border px-4 py-3 text-sm leading-[1.55] outline-none transition-colors placeholder:opacity-70 disabled:cursor-not-allowed disabled:opacity-70"
                    style={{ background: '#fff', color: 'var(--text-primary)', borderColor: 'var(--line)' }}
                  />

                  <textarea
                    id="questions-input"
                    value={currentQuestions}
                    onChange={(e) => handleQuestionsChange(e.target.value)}
                    placeholder="Questions soulevées par cette carte (optionnel)..."
                    disabled={submitting}
                    className="mt-3 min-h-[80px] w-full resize-y rounded-[14px] border px-4 py-3 text-sm leading-[1.55] outline-none transition-colors placeholder:opacity-70 disabled:cursor-not-allowed disabled:opacity-70"
                    style={{ background: '#fff', color: 'var(--text-primary)', borderColor: 'var(--line)' }}
                  />

                  <div className="mt-4 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-3">
                      <p className="text-sm font-semibold" style={{ color: 'var(--ink-soft)' }}>
                        {t('rate')}
                      </p>
                      <RatingPill
                        active={currentRating === 'like'}
                        disabled={submitting}
                        label={t('useful')}
                        emoji="👍"
                        activeColor="#10b981"
                        onClick={() => handleRatingChange('like')}
                      />
                      <RatingPill
                        active={currentRating === 'dislike'}
                        disabled={submitting}
                        label={t('not_useful')}
                        emoji="👎"
                        activeColor="#ef4444"
                        onClick={() => handleRatingChange('dislike')}
                      />
                    </div>
                  </div>

                  <div className="mt-6 flex flex-col sm:flex-row items-center gap-3">
                    <motion.button
                      id="btn-stuck"
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => setIsCoachMenuOpen(true)}
                      className="w-full sm:w-auto rounded-full border px-5 py-3.5 text-sm font-bold transition-all shadow-sm"
                      style={{ background: '#eff6ff', borderColor: '#bfdbfe', color: '#2563eb' }}
                    >
                      Je suis bloqué 🧠
                    </motion.button>

                    <div className="flex-1 flex gap-3 w-full">
                      <motion.button
                        id="btn-new-card"
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={handleNewCard}
                        className="flex-1 rounded-full border px-5 py-3.5 text-sm font-semibold transition-colors"
                        style={{ background: 'var(--paper)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }}
                      >
                        {t('new_card')}
                      </motion.button>
                      <motion.button
                        id="btn-next-step"
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={handleNextStep}
                        disabled={submitting}
                        className="flex-1 rounded-full px-5 py-3.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                        style={{ background: phaseInfo.color, boxShadow: `0 4px 24px ${phaseInfo.color}26`, fontFamily: 'var(--font-display)' }}
                      >
                        {submitting ? t('saving') : currentPhaseIndex === PHASE_ORDER.length - 1 ? t('finish') : t('next_step')}
                      </motion.button>
                    </div>
                  </div>

                  {error && (
                    <motion.p
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-4 rounded-[14px] border px-4 py-2 text-center text-sm"
                      style={{ color: '#b42318', background: 'rgba(239,68,68,0.08)', borderColor: 'rgba(239,68,68,0.18)' }}
                    >
                      {error}
                    </motion.p>
                  )}
                </div>

                {/* Custom Card Drawer Section */}
                <aside className="rounded-[20px] border bg-[var(--paper)] p-6 shadow-[var(--shadow)]" style={{ borderColor: 'var(--line)' }}>
                  <div className="mb-3 text-[12px] font-bold uppercase tracking-[0.08em]" style={{ color: 'var(--ink-soft)' }}>
                    {t('custom_card_title')}
                  </div>
                  <div className="space-y-3">
                    <input
                      value={customQuestion}
                      onChange={(event) => setCustomQuestion(event.target.value)}
                      placeholder={t('custom_card_placeholder')}
                      className="w-full rounded-[14px] border px-4 py-3 text-sm outline-none placeholder:opacity-70"
                      style={{ background: '#fff', color: 'var(--text-primary)', borderColor: 'var(--line)' }}
                    />
                    <div className="flex items-center justify-between">
                      <button
                        onClick={handleAddCustomCard}
                        className="rounded-full border px-5 py-2 text-sm font-semibold transition-colors hover:bg-[var(--ink)] hover:text-[var(--cream)]"
                        style={{ background: 'var(--paper)', borderColor: 'var(--line)', color: 'var(--text-primary)' }}
                      >
                        {t('add_card_btn')}
                      </button>
                      <p className="text-xs leading-[1.5]" style={{ color: 'var(--ink-soft)' }}>
                        Current deck: {phaseInfo.letter} {phaseInfo.label}
                      </p>
                    </div>
                  </div>
                </aside>
              </div>
            </div>
          </main>
        </>
      )}

      <FacilitatorModal
        isOpen={isFacilitatorOpen}
        onClose={() => setIsFacilitatorOpen(false)}
        content={facilitatorContent}
        isLoading={agentLoading}
      />
      <CoachMenu
        isOpen={isCoachMenuOpen}
        onClose={() => setIsCoachMenuOpen(false)}
        onSelectStrategy={handleCoachStrategy}
      />
      <AgentResponseDrawer
        isOpen={isResponseDrawerOpen}
        onClose={() => setIsResponseDrawerOpen(false)}
        agentType={responseAgentType}
        initialMessage={initialAgentMessage}
        conversationId={conversationId}
        token={token ?? ''}
      />
    </div>
  )
}
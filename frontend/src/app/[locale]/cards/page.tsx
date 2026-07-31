'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { AnimatePresence, motion } from 'framer-motion'
import { fetchCards, completeSession, submitToCoach } from '@/lib/api'
import {
  useSessionStore,
  PHASE_ORDER,
  PHASE_LABELS,
} from '@/store/useSessionStore'
import { useAuthStore } from '@/store/useAuthStore'
import { useAudioRecorder } from '@/lib/useAudioRecorder'
import type { CardPhase } from '@/types'

// ─── Phase config ─────────────────────────────────────────────────────────────
const PHASE_CONFIG: Record<CardPhase, { color: string; glow: string; border: string; icon: string; label: string }> = {
  problem_focused: {
    color: '#f59e0b',
    glow: 'rgba(245,158,11,0.25)',
    border: 'rgba(245,158,11,0.45)',
    icon: '🔍',
    label: 'Problem-Focused',
  },
  solution_focused: {
    color: '#06b6d4',
    glow: 'rgba(6,182,212,0.25)',
    border: 'rgba(6,182,212,0.45)',
    icon: '⚡',
    label: 'Solution-Focused',
  },
  continuous_development: {
    color: '#10b981',
    glow: 'rgba(16,185,129,0.25)',
    border: 'rgba(16,185,129,0.45)',
    icon: '🌱',
    label: 'Continuous Development',
  },
}

// ─── Phase Stepper ────────────────────────────────────────────────────────────
function PhaseStepper({ currentIndex }: { currentIndex: number }) {
  return (
    <div className="flex items-center gap-0">
      {PHASE_ORDER.map((phase, i) => {
        const cfg = PHASE_CONFIG[phase]
        const isDone = i < currentIndex
        const isActive = i === currentIndex

        return (
          <div key={phase} className="flex items-center">
            <motion.div
              layout
              className="relative flex flex-col items-center"
            >
              <motion.div
                className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-all"
                animate={{
                  borderColor: isActive ? cfg.color : isDone ? cfg.color : 'rgba(255,255,255,0.12)',
                  background: isActive
                    ? `rgba(${cfg.color === '#f59e0b' ? '245,158,11' : cfg.color === '#06b6d4' ? '6,182,212' : '16,185,129'},0.15)`
                    : isDone
                    ? `rgba(${cfg.color === '#f59e0b' ? '245,158,11' : cfg.color === '#06b6d4' ? '6,182,212' : '16,185,129'},0.08)`
                    : 'rgba(255,255,255,0.04)',
                }}
                style={{ boxShadow: isActive ? `0 0 20px ${cfg.glow}` : 'none' }}
              >
                {isDone ? (
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ color: cfg.color }}>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <span style={{ color: isActive ? cfg.color : 'var(--text-muted)' }}>{cfg.icon}</span>
                )}
              </motion.div>
              <span
                className="absolute -bottom-6 text-xs font-medium whitespace-nowrap hidden sm:block"
                style={{ color: isActive ? cfg.color : 'var(--text-muted)' }}
              >
                {cfg.label}
              </span>
            </motion.div>

            {i < PHASE_ORDER.length - 1 && (
              <div
                className="w-16 sm:w-24 h-px mx-1"
                style={{
                  background: i < currentIndex
                    ? `linear-gradient(90deg, ${PHASE_CONFIG[PHASE_ORDER[i]].color}, ${PHASE_CONFIG[PHASE_ORDER[i + 1]].color})`
                    : 'var(--border-subtle)',
                }}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── Rating Button ─────────────────────────────────────────────────────────────
function RatingButton({
  id,
  active,
  onClick,
  icon,
  label,
  activeColor,
  disabled = false,
}: {
  id: string
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
  activeColor: string
  disabled?: boolean
}) {
  return (
    <motion.button
      id={id}
      whileHover={disabled ? {} : { scale: 1.08 }}
      whileTap={disabled ? {} : { scale: 0.92 }}
      onClick={disabled ? undefined : onClick}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      className="flex flex-col items-center gap-1.5 px-5 py-3 rounded-2xl transition-all"
      style={{
        background: active ? `${activeColor}22` : 'var(--bg-elevated)',
        border: `1.5px solid ${active ? activeColor : 'var(--border-subtle)'}`,
        boxShadow: active ? `0 0 20px ${activeColor}44` : 'none',
        color: active ? activeColor : 'var(--text-muted)',
        opacity: disabled && !active ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer'
      }}
    >
      <span className="text-2xl leading-none">{icon}</span>
      <span className="text-xs font-medium">{label}</span>
    </motion.button>
  )
}

// ─── Main Cards Page ──────────────────────────────────────────────────────────
export default function CardsPage() {
  const t = useTranslations('cards')
  const tNav = useTranslations('nav')
  const locale = useLocale()
  const router = useRouter()
  
  const {
    sessionId,
    currentPhase,
    cards,
    currentRating,
    currentAnswer,
    userInteractions,
    isCompleted,
    setCards,
    setCurrentRating,
    setCurrentAnswer,
    setCurrentQuestions,
    setAiFeedback,
    setPreConfidence,
    addPhaseEvaluation,
    buildCurrentInteraction,
    goToNextCard,
    goToNextPhase,
    getCurrentCard,
    getCurrentPhaseIndex,
  } = useSessionStore()
  
  const { preConfidence } = useSessionStore()
  
  const { isAuthenticated } = useAuthStore()

  const [loadingCards, setLoadingCards] = useState(!cards)
  const [submittingCoach, setSubmittingCoach] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [cardDirection, setCardDirection] = useState<1 | -1>(1)
  const [error, setError] = useState<string | null>(null)

  // Evaluation state
  const [showPreEval, setShowPreEval] = useState(false)
  const [tempPreConfidence, setTempPreConfidence] = useState<number>(5)
  
  const [showPhaseEval, setShowPhaseEval] = useState(false)
  const [phaseDifficulty, setPhaseDifficulty] = useState<number>(5)

  // Audio Recorder
  const { isRecording, isUploading, startRecording, stopRecording, error: audioError } = useAudioRecorder(sessionId)

  // Timer: tracks seconds spent on current card
  const timerRef = useRef<number>(0)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const startTimer = useCallback(() => {
    timerRef.current = 0
    if (intervalRef.current) clearInterval(intervalRef.current)
    intervalRef.current = setInterval(() => { timerRef.current += 1 }, 1000)
  }, [])

  const stopTimer = useCallback((): number => {
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null }
    return timerRef.current
  }, [])

  // Redirect to landing if no session
  useEffect(() => {
    if (!sessionId && !isCompleted) { router.replace(`/${locale}`); return }
    if (isCompleted) { router.replace(`/${locale}/complete`); return }
  }, [sessionId, isCompleted, router, locale])

  // Load cards
  useEffect(() => {
    if (!cards) {
      fetchCards()
        .then((c) => { setCards(c); setLoadingCards(false) })
        .catch(() => { setError('Failed to load cards. Is the backend running?'); setLoadingCards(false) })
    } else {
      setLoadingCards(false)
    }
  }, [cards, setCards])

  // Start timer when card changes
  useEffect(() => {
    startTimer()
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [getCurrentCard()?.id, startTimer])

  // Show pre-evaluation on first render if needed
  useEffect(() => {
    if (preConfidence === null && currentPhase === 'problem_focused' && cards) {
      const idx = useSessionStore.getState().phaseCardIndices['problem_focused']
      if (idx === 0) {
        setShowPreEval(true)
      }
    }
  }, [preConfidence, currentPhase, cards])

  // ── Handlers ────────────────────────────────────────────────────────────────

  async function handleAskCoach() {
    if (!sessionId) return
    const elapsed = stopTimer()
    const interaction = buildCurrentInteraction('next_step', elapsed) // we use next_step as a placeholder action
    if (!interaction) return

    setSubmittingCoach(true)
    setError(null)
    try {
      const response = await submitToCoach(sessionId, interaction)
      setAiFeedback(response.ai_feedback)
    } catch (err) {
      setError('Failed to reach AI Coach. Please check your connection.')
    } finally {
      setSubmittingCoach(false)
    }
  }

  function handleNewCard() {
    // When aiFeedback is populated, they already spent time and we stopped the timer, but just in case:
    const elapsed = stopTimer()
    setCardDirection(1)
    goToNextCard(elapsed)
    setError(null)
  }

  function handleNextStep() {
    setShowPhaseEval(true)
  }

  async function submitPhaseEval() {
    addPhaseEvaluation(currentPhase, phaseDifficulty)
    setShowPhaseEval(false)
    setPhaseDifficulty(5) // reset for next time

    const elapsed = stopTimer()
    setCardDirection(-1)
    const result = goToNextPhase(elapsed)

    if (result === 'completed') {
      useSessionStore.setState({ isCompleted: true })
      router.push(`/${locale}/complete`)
    }
    setError(null)
  }

  // ── Render guards ────────────────────────────────────────────────────────────
  const currentCard = getCurrentCard()
  const phaseIndex = getCurrentPhaseIndex()
  const cfg = PHASE_CONFIG[currentPhase]
  const phaseCards = cards?.[currentPhase] ?? []
  const totalInPhase = phaseCards.length
  const seenInPhase = (cards ? (useSessionStore.getState().phaseCardIndices[currentPhase]) : 0) + 1

  const isInputValid = currentRating !== 'none' && currentAnswer.trim() !== ''
  const hasCoachResponded = aiFeedback !== null

  if (!sessionId || isCompleted) return null

  if (loadingCards) {
    return (
      <div className="min-h-screen flex items-center justify-center flex-col gap-4" style={{ background: 'var(--bg-base)' }}>
        <motion.div
          className="w-12 h-12 rounded-full border-2"
          style={{ borderColor: `${cfg.color} transparent`, borderTopColor: cfg.color }}
          animate={{ rotate: 360 }}
          transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
        />
        <p style={{ color: 'var(--text-secondary)' }}>{t('loading')}</p>
      </div>
    )
  }

  if (!currentCard) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg-base)' }}>
        <p style={{ color: 'var(--text-secondary)' }}>No cards available for this phase.</p>
      </div>
    )
  }

  if (showPreEval) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: 'var(--bg-base)' }}>
        <motion.div 
          className="max-w-md w-full p-8 rounded-3xl"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <h2 className="text-2xl font-bold mb-4 text-center">Avant de commencer</h2>
          <p className="text-sm text-center mb-8" style={{ color: 'var(--text-secondary)' }}>
            Sur une échelle de 0 à 10, quel est votre niveau de confiance pour aborder ce défi ?
          </p>
          <div className="mb-8">
            <input 
              type="range" min="0" max="10" step="1"
              value={tempPreConfidence}
              onChange={(e) => setTempPreConfidence(Number(e.target.value))}
              className="w-full accent-purple-500"
            />
            <div className="flex justify-between text-xs mt-2 font-medium" style={{ color: 'var(--text-muted)' }}>
              <span>0 (Faible)</span>
              <span className="text-lg" style={{ color: 'var(--text-primary)' }}>{tempPreConfidence}</span>
              <span>10 (Élevée)</span>
            </div>
          </div>
          <button 
            onClick={() => {
              setPreConfidence(tempPreConfidence)
              setShowPreEval(false)
              startTimer()
            }}
            className="w-full py-3 rounded-xl font-bold text-white transition-all"
            style={{ background: 'var(--primary)', boxShadow: '0 4px 14px rgba(124,58,237,0.3)' }}
          >
            Démarrer la session
          </button>
        </motion.div>
      </div>
    )
  }

  if (showPhaseEval) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: 'var(--bg-base)' }}>
        <motion.div 
          className="max-w-md w-full p-8 rounded-3xl"
          style={{ background: 'var(--bg-surface)', border: `1px solid ${cfg.border}` }}
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <div className="flex justify-center mb-4 text-4xl">{cfg.icon}</div>
          <h2 className="text-2xl font-bold mb-2 text-center">Fin de la phase {cfg.label}</h2>
          <p className="text-sm text-center mb-8" style={{ color: 'var(--text-secondary)' }}>
            Comment évaluez-vous la difficulté de cette phase ? (0 = très facile, 10 = très difficile)
          </p>
          <div className="mb-8">
            <input 
              type="range" min="0" max="10" step="1"
              value={phaseDifficulty}
              onChange={(e) => setPhaseDifficulty(Number(e.target.value))}
              className="w-full"
              style={{ accentColor: cfg.color }}
            />
            <div className="flex justify-between text-xs mt-2 font-medium" style={{ color: 'var(--text-muted)' }}>
              <span>0 (Facile)</span>
              <span className="text-lg" style={{ color: 'var(--text-primary)' }}>{phaseDifficulty}</span>
              <span>10 (Difficile)</span>
            </div>
          </div>
          <button 
            onClick={submitPhaseEval}
            className="w-full py-3 rounded-xl font-bold text-white transition-all"
            style={{ background: cfg.color, boxShadow: `0 4px 14px ${cfg.glow}` }}
          >
            Continuer
          </button>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--bg-base)' }}>
      {/* Background glow */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10 transition-all duration-1000"
        style={{
          background: `radial-gradient(ellipse 70% 50% at 50% 0%, ${cfg.glow}, transparent 60%), var(--bg-base)`,
        }}
      />

      {/* ── Header ── */}
      <header className="flex items-center justify-between px-6 pt-6 pb-2 max-w-3xl mx-auto w-full">
        <button
          onClick={() => router.push(isAuthenticated ? `/${locale}/dashboard` : `/${locale}`)}
          className="text-sm flex items-center gap-1.5 transition-opacity hover:opacity-70"
          style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-display)' }}
        >
          {tNav('back')}
        </button>
        <div className="flex gap-2">
          {audioError && <span className="text-xs text-red-500 self-center">{audioError}</span>}
          {isUploading && <span className="text-xs text-neutral-500 self-center">Envoi audio...</span>}
          <button
            onClick={isRecording ? stopRecording : startRecording}
            className="text-xs px-3 py-1.5 rounded-full transition-colors flex items-center gap-2"
            style={{ 
              background: isRecording ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-elevated)', 
              color: isRecording ? '#ef4444' : 'var(--text-muted)', 
              border: `1px solid ${isRecording ? 'rgba(239, 68, 68, 0.5)' : 'var(--border-subtle)'}` 
            }}
          >
            {isRecording ? <><span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> Stop Rec</> : '🎙️ Rec'}
          </button>
          <span className="text-xs px-3 py-1.5 rounded-full" style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
            {tNav(userInteractions.length === 1 ? 'interactions' : 'interactions_plural', { count: userInteractions.length })}
          </span>
        </div>
      </header>

      {/* ── Phase stepper ── */}
      <div className="flex justify-center pt-6 pb-10">
        <PhaseStepper currentIndex={phaseIndex} />
      </div>

      {/* ── Phase label (mobile) ── */}
      <div className="sm:hidden text-center mb-2">
        <span className="text-sm font-medium" style={{ color: cfg.color }}>{cfg.icon} {cfg.label}</span>
      </div>

      {/* ── Card ── */}
      <main className="flex-1 flex flex-col items-center justify-start px-4 pb-8">
        <div className="w-full max-w-2xl">
          {/* Card count */}
          <div className="flex justify-between items-center mb-4 px-1">
            <span className="text-xs font-medium" style={{ color: cfg.color }}>
              {cfg.icon} {PHASE_LABELS[currentPhase]}
            </span>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('card_count', { current: seenInPhase, total: totalInPhase })}
            </span>
          </div>

          {/* Animated card */}
          <AnimatePresence mode="wait" custom={cardDirection}>
            <motion.article
              key={currentCard.id}
              custom={cardDirection}
              initial={{ x: cardDirection * 80, opacity: 0, scale: 0.96 }}
              animate={{ x: 0, opacity: 1, scale: 1 }}
              exit={{ x: cardDirection * -80, opacity: 0, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 300, damping: 28 }}
              className="relative rounded-3xl p-8 sm:p-10 mb-6 overflow-hidden"
              style={{
                background: `radial-gradient(ellipse at top right, ${cfg.glow}, var(--bg-surface) 60%)`,
                border: `1px solid ${cfg.border}`,
                boxShadow: `0 20px 60px rgba(0,0,0,0.5), 0 0 40px ${cfg.glow}`,
                minHeight: 280,
              }}
            >
              {/* Decorative corner accent */}
              <div
                aria-hidden
                className="absolute top-0 right-0 w-40 h-40 opacity-20 pointer-events-none"
                style={{
                  background: `radial-gradient(circle at top right, ${cfg.color}, transparent 70%)`,
                  borderRadius: '0 1.5rem 0 0',
                }}
              />

              <div className="relative">
                <div
                  className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full mb-6"
                  style={{ background: `${cfg.color}20`, color: cfg.color, border: `1px solid ${cfg.color}40` }}
                >
                  <span>{cfg.icon}</span>
                  <span className="uppercase tracking-wider">{cfg.label}</span>
                </div>

                <blockquote
                  className="text-xl sm:text-2xl font-semibold leading-relaxed"
                  style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)', letterSpacing: '-0.01em' }}
                >
                  "{currentCard.question_text}"
                </blockquote>
              </div>
            </motion.article>
          </AnimatePresence>

          {/* ── Answer Input ── */}
          <motion.div 
            className="w-full mb-8 px-1"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
          >
            <textarea
              id="answer-input"
              value={currentAnswer}
              onChange={(e) => setCurrentAnswer(e.target.value)}
              placeholder={t('answer_placeholder')}
              disabled={hasCoachResponded || submittingCoach}
              className="w-full min-h-[120px] p-4 sm:p-5 rounded-3xl text-sm sm:text-base resize-y transition-all focus:outline-none placeholder:text-neutral-500/70 disabled:opacity-70 disabled:cursor-not-allowed"
              style={{
                background: 'var(--bg-elevated)',
                border: `1px solid var(--border-subtle)`,
                color: 'var(--text-primary)',
                boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.1)',
              }}
              onFocus={(e) => {
                if (!hasCoachResponded && !submittingCoach) {
                  e.target.style.borderColor = cfg.color
                  e.target.style.boxShadow = `0 0 15px ${cfg.glow}, inset 0 2px 4px rgba(0,0,0,0.1)`
                }
              }}
              onBlur={(e) => {
                e.target.style.borderColor = 'var(--border-subtle)'
                e.target.style.boxShadow = 'inset 0 2px 4px rgba(0,0,0,0.1)'
              }}
            />
            
            {/* User Questions Field */}
            <textarea
              id="questions-input"
              value={useSessionStore.getState().currentQuestions}
              onChange={(e) => setCurrentQuestions(e.target.value)}
              placeholder="Questions soulevées par cette carte (optionnel)..."
              disabled={hasCoachResponded || submittingCoach}
              className="w-full min-h-[80px] p-4 sm:p-5 mt-4 rounded-3xl text-sm sm:text-base resize-y transition-all focus:outline-none placeholder:text-neutral-500/70 disabled:opacity-70 disabled:cursor-not-allowed"
              style={{
                background: 'var(--bg-elevated)',
                border: `1px solid var(--border-subtle)`,
                color: 'var(--text-primary)',
                boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.1)',
              }}
              onFocus={(e) => {
                if (!hasCoachResponded && !submittingCoach) {
                  e.target.style.borderColor = cfg.color
                  e.target.style.boxShadow = `0 0 15px ${cfg.glow}, inset 0 2px 4px rgba(0,0,0,0.1)`
                }
              }}
              onBlur={(e) => {
                e.target.style.borderColor = 'var(--border-subtle)'
                e.target.style.boxShadow = 'inset 0 2px 4px rgba(0,0,0,0.1)'
              }}
            />
          </motion.div>

          {/* ── Rating ── */}
          <div className="flex items-center justify-center gap-4 mb-8">
            <p className="text-sm mr-2" style={{ color: 'var(--text-muted)' }}>{t('rate')}</p>
            <RatingButton
              id="btn-like"
              active={currentRating === 'like'}
              onClick={() => setCurrentRating(currentRating === 'like' ? 'none' : 'like')}
              icon="👍"
              label={t('useful')}
              activeColor="#10b981"
              disabled={hasCoachResponded || submittingCoach}
            />
            <RatingButton
              id="btn-dislike"
              active={currentRating === 'dislike'}
              onClick={() => setCurrentRating(currentRating === 'dislike' ? 'none' : 'dislike')}
              icon="👎"
              label={t('not_useful')}
              activeColor="#ef4444"
              disabled={hasCoachResponded || submittingCoach}
            />
          </div>

          {/* ── AI Coach Feedback ── */}
          <AnimatePresence>
            {aiFeedback && (
              <motion.div
                initial={{ opacity: 0, height: 0, y: -20 }}
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-8 rounded-2xl p-5 overflow-hidden"
                style={{
                  background: 'rgba(124, 58, 237, 0.1)',
                  border: '1px solid rgba(124, 58, 237, 0.3)',
                  boxShadow: '0 10px 30px rgba(124, 58, 237, 0.15)',
                }}
              >
                <div className="flex items-start gap-3">
                  <div className="text-2xl mt-1">🤖</div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1" style={{ color: '#8b5cf6' }}>
                      {t('coach_feedback')}
                    </h4>
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                      {aiFeedback}
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Actions ── */}
          <div className="flex flex-col sm:flex-row gap-3">
            {!hasCoachResponded ? (
              <motion.button
                id="btn-ask-coach"
                whileHover={{ scale: isInputValid ? 1.02 : 1 }}
                whileTap={{ scale: isInputValid ? 0.97 : 1 }}
                onClick={handleAskCoach}
                disabled={!isInputValid || submittingCoach}
                className="flex-1 py-4 px-6 rounded-2xl font-semibold text-sm text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                style={{
                  background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
                  boxShadow: '0 4px 24px rgba(124,58,237,0.4)',
                  fontFamily: 'var(--font-display)',
                }}
                title={!isInputValid ? t('validation') : ""}
              >
                {submittingCoach ? (
                  <>
                    <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    {t('getting_feedback')}
                  </>
                ) : (
                  t('ask_coach')
                )}
              </motion.button>
            ) : (
              <>
                <motion.button
                  id="btn-new-card"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={handleNewCard}
                  className="flex-1 py-4 px-6 rounded-2xl font-semibold text-sm transition-all"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-muted)',
                    color: 'var(--text-secondary)',
                    fontFamily: 'var(--font-display)',
                  }}
                >
                  {t('new_card')}
                </motion.button>

                <motion.button
                  id="btn-next-step"
                  whileHover={{ scale: !submitting ? 1.02 : 1 }}
                  whileTap={{ scale: !submitting ? 0.97 : 1 }}
                  onClick={handleNextStep}
                  disabled={submitting}
                  className="flex-1 py-4 px-6 rounded-2xl font-semibold text-sm text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{
                    background: `linear-gradient(135deg, ${cfg.color}dd, ${cfg.color})`,
                    boxShadow: `0 4px 24px ${cfg.glow}, 0 0 40px ${cfg.glow}`,
                    fontFamily: 'var(--font-display)',
                  }}
                >
                  {submitting ? (
                    <span className="flex items-center justify-center gap-2">
                      <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      {t('saving')}
                    </span>
                  ) : phaseIndex === PHASE_ORDER.length - 1 ? (
                    t('finish')
                  ) : (
                    t('next_step')
                  )}
                </motion.button>
              </>
            )}
          </div>

          {error && (
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-4 text-sm text-center px-4 py-2 rounded-xl"
              style={{ color: '#f87171', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)' }}
            >
              {error}
            </motion.p>
          )}
        </div>
      </main>
    </div>
  )
}

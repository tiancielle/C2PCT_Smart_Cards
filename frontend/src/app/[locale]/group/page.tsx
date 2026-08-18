'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { AnimatePresence, motion } from 'framer-motion'
import { fetchCards, completeSession } from '@/lib/api'
import { useGroupStore } from '@/store/useGroupStore'
import { useAuthStore } from '@/store/useAuthStore'
import {
  useSessionStore,
  PHASE_ORDER,
  PHASE_LABELS,
  PHASE_DESCRIPTIONS,
} from '@/store/useSessionStore'
import { useAudioRecorder } from '@/lib/useAudioRecorder'
import type { CardPhase } from '@/types'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

const PHASE_CONFIG: Record<CardPhase, { color: string; glow: string; border: string; icon: string; label: string }> = {
  understand: { color: '#5B7C99', glow: 'rgba(91,124,153,0.25)', border: 'rgba(91,124,153,0.45)', icon: '🔍', label: 'Understand' },
  decompose: { color: '#C98A3D', glow: 'rgba(201,138,61,0.25)', border: 'rgba(201,138,61,0.45)', icon: '🧩', label: 'Decompose' },
  structure: { color: '#5C8A62', glow: 'rgba(92,138,98,0.25)', border: 'rgba(92,138,98,0.45)', icon: '📋', label: 'Structure' },
  transfer_generalize: { color: '#B85C4A', glow: 'rgba(184,92,74,0.25)', border: 'rgba(184,92,74,0.45)', icon: '🔄', label: 'Transfer & Generalize' },
  communicate: { color: '#457B9D', glow: 'rgba(69,123,157,0.25)', border: 'rgba(69,123,157,0.45)', icon: '💬', label: 'Communicate' },
  evaluate_improve: { color: '#925392', glow: 'rgba(146,83,146,0.25)', border: 'rgba(146,83,146,0.45)', icon: '🔧', label: 'Evaluate & Improve' },
  metacognition: { color: '#3C3C3C', glow: 'rgba(60,60,60,0.25)', border: 'rgba(60,60,60,0.45)', icon: '🧠', label: 'Metacognition' },
}

export default function GroupPage() {
  const t = useTranslations('group')
  const tNav = useTranslations('nav')
  const locale = useLocale()
  const router = useRouter()
  const searchParams = useSearchParams()

  const sessionId = searchParams.get('sessionId') || searchParams.get('id')
  const workshopId = searchParams.get('workshopId')

  // Auth
  const { token, user } = useAuthStore()

  // Group WS
  const {
    connect, disconnect, isConnected, participants, participantsSubmitted, chatMessages,
    sendMessage, clientId, groupPhaseState, groupJustificationText, groupVotes, setGroupJustificationText
  } = useGroupStore()

  // Per-participant session store (individual card navigation)
  const {
    cards, currentPhase, setSession, setCards,
    getCurrentCard, getCurrentPhaseIndex, goToNextCard, goToNextPhase,
    currentRating, currentAnswer, currentQuestions,
    setCurrentRating, setCurrentAnswer, setCurrentQuestions,
    userInteractions, reset,
  } = useSessionStore()

  const [loadingCards, setLoadingCards] = useState(!cards)
  const [chatInput, setChatInput] = useState('')
  const [answerSubmitted, setAnswerSubmitted] = useState(false)
  const [allPhasesComplete, setAllPhasesComplete] = useState(false)
  const [workshopAdminId, setWorkshopAdminId] = useState<string | null>(null)
  const [summarizing, setSummarizing] = useState(false)
  const [summary, setSummary] = useState<string | null>(null)
  const [isHydrated, setIsHydrated] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setIsHydrated(true)
  }, [])

  // Per-card timer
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

  // Audio
  const { isRecording, isUploading, startRecording, stopRecording, error: audioError } = useAudioRecorder(sessionId)

  // ── 1. Bootstrap: connect WS + set session + fetch workshop info ─────────────
  useEffect(() => {
    if (!isHydrated) return
    if (!sessionId || !workshopId) { router.replace(`/${locale}/dashboard`); return }
    if (!token) { router.replace(`/${locale}/login`); return }

    setSession(sessionId)
    connect(workshopId, token)

    // Fetch workshop to know admin_id
    fetch(`${API_URL}/api/workshops/${workshopId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(w => setWorkshopAdminId(w.admin_id))
      .catch(console.error)

    return () => { disconnect() }
  }, [isHydrated, sessionId, workshopId, locale, router, token, setSession, connect, disconnect])

  // ── 2. Load cards ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!cards) {
      fetchCards(user?.discipline || undefined)
        .then(c => { setCards(c); setLoadingCards(false) })
        .catch(() => setLoadingCards(false))
    } else {
      setLoadingCards(false)
    }
  }, [cards, setCards, user?.discipline])

  // ── 3. Auto-scroll chat ──────────────────────────────────────────────────────
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight
  }, [chatMessages])

  // ── 4. Timer on card change ──────────────────────────────────────────────────
  const currentCard = getCurrentCard()
  useEffect(() => {
    startTimer()
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [currentCard?.id, startTimer])

  // ── Derived ──────────────────────────────────────────────────────────────────
  const phaseIndex = getCurrentPhaseIndex()
  const cfg = PHASE_CONFIG[currentPhase]
  const isAdmin = !!workshopAdminId && !!user && workshopAdminId === user.id
  const isFormValid = currentAnswer.trim() !== '' && currentRating !== 'none'

  // ── 5. WS Navigation Listeners ────────────────────────────────────────────────
  useEffect(() => {
    const handleDrawCard = () => {
      stopTimer()
      setAnswerSubmitted(false)
      setCurrentAnswer('')
      setCurrentQuestions('')
      setCurrentRating('none')
      goToNextCard(0, true)
      startTimer()
    }

    const handleNextPhaseWS = () => {
      stopTimer()
      setAnswerSubmitted(false)
      setCurrentAnswer('')
      setCurrentQuestions('')
      setCurrentRating('none')
      const result = goToNextPhase(0, true)
      if (result === 'completed') {
        setAllPhasesComplete(true)
        if (sessionId) {
          completeSession(sessionId, useSessionStore.getState().userInteractions, []).catch(e => {
            console.error('Failed to complete group session', e)
          })
        }
      }
      startTimer()
    }

    window.addEventListener('group_draw_card', handleDrawCard)
    window.addEventListener('group_next_phase', handleNextPhaseWS)
    return () => {
      window.removeEventListener('group_draw_card', handleDrawCard)
      window.removeEventListener('group_next_phase', handleNextPhaseWS)
    }
  }, [sessionId, stopTimer, startTimer, goToNextCard, goToNextPhase, setCurrentAnswer, setCurrentQuestions, setCurrentRating])

  // ── Handlers ─────────────────────────────────────────────────────────────────
  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    sendMessage('chat', { content: chatInput.trim() })
    setChatInput('')
  }

  function handleSubmitAnswer() {
    const elapsed = stopTimer()

    // Record in store
    const state = useSessionStore.getState()
    const card = state.getCurrentCard()
    if (!card) return

    const interaction = {
      card_id: card.id,
      phase: card.phase,
      action: 'drawn' as const,
      rating: currentRating,
      action_taken: 'new_card' as const,
      timestamp: new Date().toISOString(),
      time_spent_seconds: Math.max(0, Math.round(elapsed)),
      user_answer: currentAnswer.trim(),
      user_questions: currentQuestions.trim() || null,
      question_text: card.question_text,
      ai_synthesis: null,
    }
    useSessionStore.setState(s => ({ userInteractions: [...s.userInteractions, interaction] }))

    // Announce submission in chat
    sendMessage('chat', { content: `✅ ${user?.email ?? 'Participant'} a soumis une réponse.` })
    sendMessage('submit_answer')

    setAnswerSubmitted(true)
  }

  function handleNextCard() {
    sendMessage('draw_card')
  }

  function handleNextPhase() {
    if (phaseIndex === PHASE_ORDER.length - 1) {
      sendMessage('next_phase')
    } else {
      sendMessage('start_justification')
    }
  }

  function handleStartVoting() {
    sendMessage('start_voting')
  }

  function handleVote(vote: 'accept' | 'reject') {
    sendMessage('submit_vote', { vote })
  }

  // Voting resolution (Admin only)
  useEffect(() => {
    if (isAdmin && groupPhaseState === 'voting') {
      // Need at least one participant and everyone must have voted
      const totalVoters = Object.keys(groupVotes).length
      const allVoted = participants.length > 0 && participants.every(p => groupVotes[p] !== undefined)
      if (allVoted) {
        const allAccepted = participants.every(p => groupVotes[p] === 'accept')
        if (allAccepted) {
          sendMessage('next_phase')
        } else {
          sendMessage('reject_justification')
          sendMessage('chat', { content: `❌ ${t('vote_rejected')}` })
        }
      }
    }
  }, [isAdmin, groupPhaseState, groupVotes, participants, sendMessage, t])

  async function handleSummarize() {
    if (!sessionId || !token) return
    setSummarizing(true)
    setSummary(null)
    try {
      const res = await fetch(`${API_URL}/api/groups/${sessionId}/summary`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      setSummary(data.ai_synthesis)
      sendMessage('chat', { content: `📊 Synthèse générée — consultez le rapport.` })
    } catch {
      setSummary('Erreur lors de la génération de la synthèse.')
    } finally {
      setSummarizing(false)
    }
  }

  // ── Render Guards ─────────────────────────────────────────────────────────────
  if (!isHydrated || !sessionId) return null

  if (loadingCards || !isConnected) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4" style={{ background: 'var(--bg-base)' }}>
        <motion.div
          className="w-10 h-10 rounded-full border-2 border-t-purple-500"
          animate={{ rotate: 360 }}
          transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
        />
        <p style={{ color: 'var(--text-secondary)' }}>{t('waiting')}</p>
      </div>
    )
  }

  // ── All phases complete screen ─────────────────────────────────────────────
  if (allPhasesComplete) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: 'var(--bg-base)' }}>
        <motion.div
          className="max-w-lg w-full p-10 rounded-3xl text-center"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <div className="text-6xl mb-4">🎉</div>
          <h2 className="text-3xl font-extrabold mb-3" style={{ fontFamily: 'var(--font-display)' }}>
            Toutes les phases terminées !
          </h2>
          <p className="text-sm mb-8" style={{ color: 'var(--text-secondary)' }}>
            Vous avez complété les {PHASE_ORDER.length} phases C2PCT.<br />
            {userInteractions.length} réponses enregistrées.
          </p>

          {/* Admin-only: Summarize workshop */}
          {isAdmin && (
            <div className="mb-6 p-5 rounded-2xl" style={{ background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.25)' }}>
              <p className="text-sm font-semibold mb-3" style={{ color: '#a78bfa' }}>
                🛡️ Accès Administrateur — Générer la synthèse collective
              </p>
              <button
                onClick={handleSummarize}
                disabled={summarizing}
                className="w-full py-3 rounded-xl font-bold text-white transition-all disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', boxShadow: '0 4px 14px rgba(124,58,237,0.35)' }}
              >
                {summarizing ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Analyse en cours…
                  </span>
                ) : '📊 Générer la synthèse du workshop'}
              </button>
            </div>
          )}

          {/* Summary output */}
          {summary && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-6 p-5 rounded-2xl text-left"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
            >
              <h3 className="text-sm font-bold mb-2 text-purple-400">Synthèse collective</h3>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>{summary}</p>
            </motion.div>
          )}

          {!isAdmin && (
            <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>
              En attente que l'administrateur génère la synthèse collective.
            </p>
          )}

          <button
            onClick={() => { reset(); router.push(`/${locale}/dashboard`) }}
            className="px-8 py-3 rounded-xl font-semibold text-sm text-white transition-all"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-muted)', color: 'var(--text-secondary)' }}
          >
            Quitter la session →
          </button>
        </motion.div>
      </div>
    )
  }

  // ── Main Session UI ───────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen flex flex-col md:flex-row" style={{ background: 'var(--bg-base)' }}>

      {/* ── LEFT: Card + Individual Answer ── */}
      <main className="flex-1 flex flex-col items-center px-4 pt-6 pb-8 border-r overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>

        {/* Background glow */}
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 -z-10 transition-all duration-1000"
          style={{ background: `radial-gradient(ellipse 60% 40% at 50% 0%, ${cfg.glow}, transparent 60%), var(--bg-base)` }}
        />

        {/* Header */}
        <header className="w-full max-w-2xl flex justify-between items-center mb-6">
          <button
            onClick={() => { reset(); router.push(`/${locale}/dashboard`) }}
            className="text-sm transition-opacity hover:opacity-70"
            style={{ color: 'var(--text-muted)' }}
          >
            {tNav('back')}
          </button>
          <div className="flex items-center gap-2">
            {audioError && <span className="text-xs text-red-500">{audioError}</span>}
            {isUploading && <span className="text-xs text-neutral-500">Envoi…</span>}
            <button
              onClick={isRecording ? stopRecording : startRecording}
              className="text-xs px-3 py-1.5 rounded-full transition-colors flex items-center gap-1.5"
              style={{
                background: isRecording ? 'rgba(239,68,68,0.1)' : 'var(--bg-elevated)',
                color: isRecording ? '#ef4444' : 'var(--text-muted)',
                border: `1px solid ${isRecording ? 'rgba(239,68,68,0.5)' : 'var(--border-subtle)'}`,
              }}
            >
              {isRecording
                ? <><span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />Stop Rec</>
                : '🎙️ Rec'}
            </button>
            <span className="text-xs px-3 py-1.5 rounded-full" style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
              👥 {participants.length}
            </span>
          </div>
        </header>

        <div className="w-full max-w-2xl">

          {/* Phase stepper */}
          <div className="flex items-center gap-0 justify-center mb-8">
            {PHASE_ORDER.map((phase, i) => {
              const pcfg = PHASE_CONFIG[phase]
              const isDone = i < phaseIndex
              const isAct = i === phaseIndex
              return (
                <div key={phase} className="flex items-center">
                  <div className="flex flex-col items-center">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-all"
                      style={{
                        borderColor: isAct || isDone ? pcfg.color : 'rgba(255,255,255,0.12)',
                        background: isAct ? `${pcfg.color}22` : isDone ? `${pcfg.color}11` : 'rgba(255,255,255,0.04)',
                        boxShadow: isAct ? `0 0 16px ${pcfg.glow}` : 'none',
                      }}
                    >
                      {isDone
                        ? <svg className="w-4 h-4" fill="none" stroke={pcfg.color} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                        : <span style={{ color: isAct ? pcfg.color : 'var(--text-muted)' }}>{pcfg.icon}</span>}
                    </div>
                    <span className="text-[10px] mt-1 hidden sm:block" style={{ color: isAct ? pcfg.color : 'var(--text-muted)' }}>
                      {pcfg.label}
                    </span>
                  </div>
                  {i < PHASE_ORDER.length - 1 && (
                    <div className="w-12 sm:w-20 h-px mx-1" style={{
                      background: i < phaseIndex
                        ? `linear-gradient(90deg, ${PHASE_CONFIG[PHASE_ORDER[i]].color}, ${PHASE_CONFIG[PHASE_ORDER[i + 1]].color})`
                        : 'var(--border-subtle)',
                    }} />
                  )}
                </div>
              )
            })}
          </div>

          {/* Card */}
          {currentCard && (
            <AnimatePresence mode="wait">
              <motion.article
                key={currentCard.id}
                initial={{ x: 60, opacity: 0, scale: 0.97 }}
                animate={{ x: 0, opacity: 1, scale: 1 }}
                exit={{ x: -60, opacity: 0, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 300, damping: 28 }}
                className="relative rounded-3xl p-8 mb-6 overflow-hidden"
                style={{
                  background: `radial-gradient(ellipse at top right, ${cfg.glow}, var(--bg-surface) 60%)`,
                  border: `1px solid ${cfg.border}`,
                  boxShadow: `0 20px 60px rgba(0,0,0,0.4), 0 0 30px ${cfg.glow}`,
                  minHeight: 180,
                }}
              >
                <div
                  aria-hidden
                  className="absolute top-0 right-0 w-36 h-36 opacity-20 pointer-events-none"
                  style={{ background: `radial-gradient(circle at top right, ${cfg.color}, transparent 70%)`, borderRadius: '0 1.5rem 0 0' }}
                />
                <div className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full mb-5"
                  style={{ background: `${cfg.color}20`, color: cfg.color, border: `1px solid ${cfg.color}40` }}>
                  {cfg.icon} {cfg.label}
                </div>
                <blockquote
                  className="relative text-xl sm:text-2xl font-semibold leading-relaxed"
                  style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}
                >
                  "{currentCard.question_text}"
                </blockquote>
              </motion.article>
            </AnimatePresence>
          )}

          {/* Answer form / submitted state */}
          <AnimatePresence mode="wait">
            {groupPhaseState === 'justifying' || groupPhaseState === 'voting' ? (
              <motion.div
                key="justification-view"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="mb-6 flex flex-col gap-4"
              >
                <div className="p-6 rounded-3xl" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
                  <h3 className="text-lg font-bold mb-4" style={{ color: 'var(--text-primary)' }}>{t('justification_title')}</h3>
                  
                  {isAdmin ? (
                    <div className="flex flex-col gap-3">
                      <textarea
                        value={groupJustificationText}
                        onChange={(e) => setGroupJustificationText(e.target.value)}
                        placeholder={t('justification_placeholder')}
                        disabled={groupPhaseState === 'voting'}
                        className="w-full p-4 rounded-2xl text-sm resize-y focus:outline-none transition-all"
                        rows={4}
                        style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
                      />
                      {groupPhaseState === 'justifying' ? (
                        <button
                          onClick={handleStartVoting}
                          disabled={!groupJustificationText.trim()}
                          className="w-full py-3.5 rounded-2xl font-bold text-sm text-white transition-all disabled:opacity-50"
                          style={{ background: `linear-gradient(135deg, ${cfg.color}dd, ${cfg.color})` }}
                        >
                          {t('submit_vote_btn')}
                        </button>
                      ) : (
                        <div className="flex flex-col gap-4">
                          {!groupVotes[clientId!] ? (
                            <div className="flex gap-3">
                              <button
                                onClick={() => handleVote('accept')}
                                className="flex-1 py-3 rounded-xl font-bold text-sm text-white"
                                style={{ background: '#10b981' }}
                              >
                                ✓ {t('accept_btn')}
                              </button>
                              <button
                                onClick={() => handleVote('reject')}
                                className="flex-1 py-3 rounded-xl font-bold text-sm text-white"
                                style={{ background: '#ef4444' }}
                              >
                                ✕ {t('reject_btn')}
                              </button>
                            </div>
                          ) : (
                            <div className="text-center text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
                              Vous avez voté {groupVotes[clientId!] === 'accept' ? '👍' : '👎'}
                            </div>
                          )}
                          <div className="p-4 rounded-xl text-center text-sm font-semibold" style={{ background: 'var(--bg-base)', color: 'var(--text-muted)' }}>
                            {t('waiting_votes')} ({Object.keys(groupVotes).length} / {participants.length})
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-4">
                      <div className="p-4 rounded-2xl text-sm" style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}>
                        {groupJustificationText || <span className="opacity-50">L'administrateur rédige la justification...</span>}
                      </div>
                      
                      {groupPhaseState === 'voting' && !groupVotes[clientId!] ? (
                        <div className="flex gap-3 mt-2">
                          <button
                            onClick={() => handleVote('accept')}
                            className="flex-1 py-3 rounded-xl font-bold text-sm text-white"
                            style={{ background: '#10b981' }}
                          >
                            ✓ {t('accept_btn')}
                          </button>
                          <button
                            onClick={() => handleVote('reject')}
                            className="flex-1 py-3 rounded-xl font-bold text-sm text-white"
                            style={{ background: '#ef4444' }}
                          >
                            ✕ {t('reject_btn')}
                          </button>
                        </div>
                      ) : groupPhaseState === 'voting' && groupVotes[clientId!] ? (
                        <div className="text-center text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
                          Vous avez voté {groupVotes[clientId!] === 'accept' ? '👍' : '👎'}
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              </motion.div>
            ) : !answerSubmitted ? (
              <motion.div
                key="form"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="flex flex-col gap-4 mb-6"
              >
                {/* Answer */}
                <div>
                  <label className="block text-xs mb-2 uppercase tracking-wide font-semibold" style={{ color: cfg.color }}>
                    Votre réponse <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <textarea
                    id="group-answer"
                    value={currentAnswer}
                    onChange={e => setCurrentAnswer(e.target.value)}
                    placeholder="Rédigez votre réponse personnelle…"
                    rows={5}
                    className="w-full p-5 rounded-3xl text-sm resize-y focus:outline-none transition-all"
                    style={{
                      background: 'var(--bg-elevated)',
                      border: `1.5px solid ${currentAnswer.trim() ? cfg.border : 'var(--border-subtle)'}`,
                      color: 'var(--text-primary)',
                    }}
                    onFocus={e => { e.target.style.borderColor = cfg.color; e.target.style.boxShadow = `0 0 0 3px ${cfg.glow}` }}
                    onBlur={e => { e.target.style.borderColor = currentAnswer.trim() ? cfg.border : 'var(--border-subtle)'; e.target.style.boxShadow = 'none' }}
                  />
                </div>

                {/* Questions (optional) */}
                <div>
                  <label className="block text-xs mb-2 uppercase tracking-wide font-semibold" style={{ color: 'var(--text-muted)' }}>
                    Questions soulevées <span style={{ color: 'var(--text-muted)' }}>(optionnel)</span>
                  </label>
                  <textarea
                    id="group-questions"
                    value={currentQuestions}
                    onChange={e => setCurrentQuestions(e.target.value)}
                    placeholder="Quelles questions cette carte a-t-elle soulevées ?"
                    rows={2}
                    className="w-full p-4 rounded-2xl text-sm resize-y focus:outline-none transition-all"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                </div>

                {/* Rating — mandatory */}
                <div>
                  <label className="block text-xs mb-2 uppercase tracking-wide font-semibold" style={{ color: 'var(--text-muted)' }}>
                    Évaluation de la carte <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <div className="flex gap-3">
                    {(['like', 'dislike'] as const).map(r => (
                      <button
                        key={r}
                        onClick={() => setCurrentRating(currentRating === r ? 'none' : r)}
                        className="flex-1 py-3 rounded-2xl text-sm font-semibold transition-all"
                        style={{
                          background: currentRating === r
                            ? r === 'like' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)'
                            : 'var(--bg-elevated)',
                          border: `1.5px solid ${currentRating === r
                            ? r === 'like' ? '#10b981' : '#ef4444'
                            : 'var(--border-subtle)'}`,
                          color: currentRating === r
                            ? r === 'like' ? '#10b981' : '#ef4444'
                            : 'var(--text-muted)',
                        }}
                      >
                        {r === 'like' ? '👍 Utile' : '👎 Pas utile'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Validation hint */}
                {!isFormValid && (currentAnswer.trim() || currentRating !== 'none') && (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {!currentAnswer.trim() && '⚠️ La réponse est obligatoire. '}
                    {currentRating === 'none' && '⚠️ L\'évaluation est obligatoire.'}
                  </p>
                )}

                {/* Submit */}
                <motion.button
                  whileHover={{ scale: isFormValid ? 1.02 : 1 }}
                  whileTap={{ scale: isFormValid ? 0.97 : 1 }}
                  onClick={handleSubmitAnswer}
                  disabled={!isFormValid}
                  className="w-full py-4 rounded-2xl font-bold text-sm text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    background: isFormValid
                      ? `linear-gradient(135deg, ${cfg.color}dd, ${cfg.color})`
                      : 'var(--bg-elevated)',
                    boxShadow: isFormValid ? `0 4px 20px ${cfg.glow}` : 'none',
                    color: isFormValid ? '#fff' : 'var(--text-muted)',
                    border: isFormValid ? 'none' : '1px solid var(--border-muted)',
                  }}
                >
                  ✓ Valider ma réponse
                </motion.button>
              </motion.div>
            ) : (
              <motion.div
                key="submitted"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="mb-6"
              >
                {/* Confirmed state */}
                <div
                  className="p-6 rounded-2xl text-center mb-4"
                  style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.3)' }}
                >
                  <div className="text-3xl mb-2">✅</div>
                  <p className="font-semibold" style={{ color: '#10b981' }}>Réponse enregistrée !</p>
                  <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                    Passez à la carte suivante ou à la prochaine phase.
                  </p>
                </div>

                {/* Navigation (Admin only) */}
                {isAdmin ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex gap-3">
                      <button
                        onClick={handleNextCard}
                        className="flex-1 py-3.5 rounded-2xl font-semibold text-sm transition-all"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-muted)', color: 'var(--text-secondary)' }}
                      >
                        Autre carte →
                      </button>
                      <button
                        onClick={handleNextPhase}
                        disabled={participantsSubmitted.length < participants.length}
                        className="flex-1 py-3.5 rounded-2xl font-bold text-sm text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{
                          background: `linear-gradient(135deg, ${cfg.color}dd, ${cfg.color})`,
                          boxShadow: `0 4px 20px ${cfg.glow}`,
                        }}
                      >
                        {phaseIndex === PHASE_ORDER.length - 1
                          ? '🏁 Terminer'
                          : t('finish_phase_btn')}
                      </button>
                    </div>
                    {participantsSubmitted.length < participants.length && (
                      <p className="text-center text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                        En attente des réponses... ({participantsSubmitted.length} / {participants.length})
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl text-center text-sm font-semibold" style={{ color: 'var(--text-muted)', background: 'var(--bg-elevated)' }}>
                    ⏳ En attente de l'administrateur pour passer à l'étape suivante...
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* ── RIGHT: Group Chat ── */}
      <aside className="w-full md:w-80 flex flex-col h-[50vh] md:h-screen" style={{ background: 'var(--bg-surface)' }}>
        <div className="p-4 border-b text-sm font-semibold text-center" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
          💬 Discussion de groupe
        </div>

        <div ref={chatRef} className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {chatMessages.length === 0 && (
            <p className="text-xs text-center mt-6" style={{ color: 'var(--text-muted)' }}>
              Partagez vos réflexions avec le groupe…
            </p>
          )}
          {chatMessages.map(msg => {
            const isMe = msg.sender_id === clientId
            return (
              <div key={msg.id} className={`flex flex-col max-w-[85%] ${isMe ? 'self-end items-end' : 'self-start items-start'}`}>
                <span className="text-[10px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  {isMe ? 'Vous' : 'Participant'}
                </span>
                <div
                  className="px-3 py-2 rounded-2xl text-sm"
                  style={{
                    background: isMe ? '#7c3aed' : 'var(--bg-elevated)',
                    color: isMe ? '#fff' : 'var(--text-primary)',
                    border: isMe ? 'none' : '1px solid var(--border-subtle)',
                  }}
                >
                  {msg.content}
                </div>
              </div>
            )
          })}
        </div>

        <form onSubmit={handleSendChat} className="p-4 border-t flex gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
          <input
            type="text"
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            placeholder={t('chat_placeholder')}
            className="flex-1 px-4 py-2 rounded-full text-sm focus:outline-none"
            style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
          />
          <button
            type="submit"
            disabled={!chatInput.trim()}
            className="px-4 py-2 rounded-full text-sm font-semibold bg-white text-black disabled:opacity-50"
          >
            {t('send')}
          </button>
        </form>
      </aside>
    </div>
  )
}

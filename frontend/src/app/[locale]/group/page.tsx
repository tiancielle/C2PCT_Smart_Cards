'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { AnimatePresence, motion } from 'framer-motion'
import { fetchCards, completeSession, getFacilitatorMessage, startAgentConversation } from '@/lib/api'
import FacilitatorModal from '@/components/chat/FacilitatorModal'
import CoachMenu from '@/components/chat/CoachMenu'
import AgentResponseDrawer, { AgentRoleType } from '@/components/chat/AgentResponseDrawer'
import { Lightbulb, Brain, ThumbsUp, ThumbsDown, Check, X, Mic, Square, Users } from 'lucide-react'
import { useGroupStore, type ServerState } from '@/store/useGroupStore'
import { useAuthStore } from '@/store/useAuthStore'
import {
  useGroupSessionStore,
  SessionStoreContext,
  PHASE_ORDER,
  PHASE_LABELS,
  PHASE_DESCRIPTIONS,
} from '@/store/useSessionStore'
import { useAudioRecorder } from '@/lib/useAudioRecorder'
import { RatingPill } from '@/components/RatingPill'
import type { CardPhase } from '@/types'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

const PHASE_CONFIG: Record<CardPhase, { color: string; glow: string; border: string; icon: string; label: string }> = {
  understand: { color: '#5B7C99', glow: 'rgba(91,124,153,0.25)', border: 'rgba(91,124,153,0.45)', icon: 'A', label: 'Understand' },
  decompose: { color: '#C98A3D', glow: 'rgba(201,138,61,0.25)', border: 'rgba(201,138,61,0.45)', icon: 'B', label: 'Decompose' },
  structure: { color: '#5C8A62', glow: 'rgba(92,138,98,0.25)', border: 'rgba(92,138,98,0.45)', icon: 'C', label: 'Structure' },
  transfer_generalize: { color: '#B85C4A', glow: 'rgba(184,92,74,0.25)', border: 'rgba(184,92,74,0.45)', icon: 'D', label: 'Transfer & Generalize' },
  communicate: { color: '#457B9D', glow: 'rgba(69,123,157,0.25)', border: 'rgba(69,123,157,0.45)', icon: 'E', label: 'Communicate' },
  evaluate_improve: { color: '#925392', glow: 'rgba(146,83,146,0.25)', border: 'rgba(146,83,146,0.45)', icon: 'F', label: 'Evaluate & Improve' },
  metacognition: { color: '#3C3C3C', glow: 'rgba(60,60,60,0.25)', border: 'rgba(60,60,60,0.45)', icon: 'G', label: 'Metacognition' },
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
    sendMessage, clientId, groupPhaseState, groupJustificationText, groupVotes, setGroupJustificationText,
    participantsProgress, reportProgress
  } = useGroupStore()

  // Per-participant session store (individual card navigation)
  const {
    cards, currentPhase, setSession, setCards,
    getCurrentCard, getCurrentPhaseIndex, goToNextCard, goToNextPhase,
    currentRating, currentAnswer, currentQuestions,
    setCurrentRating, setCurrentAnswer, setCurrentQuestions, setCurrentPhase,
    userInteractions, reset,
    phaseCardIndices, setPhaseCardIndex,
  } = useGroupSessionStore()

  const [loadingCards, setLoadingCards] = useState(!cards)
  const [chatInput, setChatInput] = useState('')
  const [answerSubmitted, setAnswerSubmitted] = useState(false)
  const [allPhasesComplete, setAllPhasesComplete] = useState(false)
  const [workshopAdminId, setWorkshopAdminId] = useState<string | null>(null)
  const [summarizing, setSummarizing] = useState(false)
  const [summary, setSummary] = useState<string | null>(null)
  const [isHydrated, setIsHydrated] = useState(false)

  // AI Agent States
  const [isFacilitatorOpen, setIsFacilitatorOpen] = useState(false)
  const [facilitatorContent, setFacilitatorContent] = useState('')
  const [isCoachMenuOpen, setIsCoachMenuOpen] = useState(false)
  const [isResponseDrawerOpen, setIsResponseDrawerOpen] = useState(false)
  const [responseAgentType, setResponseAgentType] = useState<AgentRoleType>(null)
  const [conversationId, setConversationId] = useState('')
  const [initialAgentMessage, setInitialAgentMessage] = useState('')
  const [agentLoading, setAgentLoading] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setIsHydrated(true)
  }, [])

  // ── Per-card timer ────────────────────────────────────────────────────────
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

    // Group progress lives in its own store; start clean when entering a different session
    if (useGroupSessionStore.getState().sessionId !== sessionId) reset()
    setSession(sessionId)
    connect(workshopId, sessionId, token)

    fetch(`${API_URL}/api/workshops/${workshopId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(w => setWorkshopAdminId(w.admin_id))
      .catch(console.error)

    return () => { disconnect() }
  }, [isHydrated, sessionId, workshopId, locale, router, token, setSession, reset, connect, disconnect])

  // ── 1.5 AI Agent Handlers ────────────────────────────────────────────────────
  useEffect(() => {
    if (!isHydrated || !sessionId || !currentPhase) return
    async function triggerFacilitator() {
      setAgentLoading(true)
      setIsFacilitatorOpen(true)
      try {
        const res = await getFacilitatorMessage(sessionId!, currentPhase)
        setFacilitatorContent(res.message)
      } catch (err) {
        console.error(err)
        setFacilitatorContent(t('agent_welcome_default'))
      } finally {
        setAgentLoading(false)
      }
    }
    triggerFacilitator()
  }, [currentPhase, isHydrated, sessionId, t])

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
      setInitialAgentMessage(t('coach_error'))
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
      setInitialAgentMessage(t('creativity_error'))
      setConversationId('error')
      setIsResponseDrawerOpen(true)
    } finally {
      setAgentLoading(false)
    }
  }

  // ── 2. Load cards ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!cards) {
      // One shared deck for the whole group (discipline decks would show members different cards)
      fetchCards()
        .then(c => { setCards(c); setLoadingCards(false) })
        .catch(() => setLoadingCards(false))
    } else {
      setLoadingCards(false)
    }
  }, [cards, setCards])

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

  // The host's card is the one the group answers; the server saves it with the group's answer
  useEffect(() => {
    if (isAdmin && isConnected && currentCard) {
      sendMessage('set_card', { card_id: currentCard.id, question_text: currentCard.question_text, phase: currentCard.phase })
    }
  }, [isAdmin, isConnected, currentCard, sendMessage])
  const isFormValid = currentAnswer.trim() !== '' && currentRating !== 'none'

  // Report progress whenever phase or card index changes
  useEffect(() => {
    if (clientId && cards) {
        const phaseIndex = getCurrentPhaseIndex()
        const cardIndex = phaseCardIndices?.[currentPhase] ?? 0
        reportProgress(clientId, phaseIndex * 100 + cardIndex)
    }
  }, [currentPhase, phaseCardIndices, cards, clientId, reportProgress, getCurrentPhaseIndex])

  // Check if all participants are at current step
  const allReady = participants.every(p => {
      const progress = participantsProgress[p]
      const phaseIndex = getCurrentPhaseIndex()
      const cardIndex = phaseCardIndices[currentPhase] ?? 0
      return progress === phaseIndex * 100 + cardIndex
  })
  
  const handleNext = () => {
    if (!allReady && user?.id !== workshopAdminId) {
        alert(t('waiting_others_alert'))
        return
    }
    const elapsed = stopTimer()
    goToNextCard(elapsed)
  }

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
          completeSession(sessionId, useGroupSessionStore.getState().userInteractions, []).catch(e => {
            console.error('Failed to complete group session', e)
          })
        }
      }
      startTimer()
    }

    // The server is the source of truth for phase/card (late joiners land on the right card)
    const handleServerState = (e: Event) => {
      const state = (e as CustomEvent<ServerState>).detail
      if (state.current_phase !== currentPhase) setCurrentPhase(state.current_phase as CardPhase)
      Object.entries(state.phase_card_indices).forEach(([phase, index]) => {
        if (phaseCardIndices[phase as CardPhase] !== index) setPhaseCardIndex(phase as CardPhase, index)
      })
    }

    const handleVoteRejected = () => {
      useGroupStore.setState(s => ({
        chatMessages: [...s.chatMessages, {
          id: Math.random().toString(36).substring(7),
          sender_id: 'system',
          content: `❌ ${t('vote_rejected')}`,
          timestamp: new Date().toISOString(),
        }],
      }))
    }

    window.addEventListener('group_draw_card', handleDrawCard)
    window.addEventListener('group_next_phase', handleNextPhaseWS)
    window.addEventListener('group_state', handleServerState)
    window.addEventListener('group_vote_rejected', handleVoteRejected)

    return () => {
      window.removeEventListener('group_draw_card', handleDrawCard)
      window.removeEventListener('group_next_phase', handleNextPhaseWS)
      window.removeEventListener('group_state', handleServerState)
      window.removeEventListener('group_vote_rejected', handleVoteRejected)
    }
  }, [sessionId, stopTimer, startTimer, goToNextCard, goToNextPhase, setCurrentAnswer, setCurrentQuestions, setCurrentRating, sendMessage, clientId, currentPhase, phaseCardIndices, setCurrentPhase, setPhaseCardIndex, t])

  // ── Handlers ─────────────────────────────────────────────────────────────────
  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    sendMessage('chat', { content: chatInput.trim() })
    setChatInput('')
  }

  function handleSubmitAnswer() {
    const elapsed = stopTimer()

    const state = useGroupSessionStore.getState()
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
    useGroupSessionStore.setState(s => ({ userInteractions: [...s.userInteractions, interaction] }))
    // Save after every card (each save replaces this member's previous one), so leaving early loses nothing
    if (sessionId) {
      completeSession(sessionId, useGroupSessionStore.getState().userInteractions, []).catch(e => {
        console.error('Failed to save group answers', e)
      })
    }

    sendMessage('chat', { content: `✅ ${user?.email ?? t('participant')} ${t('participant_submitted_chat')}` })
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

  // Teachers/admins set the pace: skip waiting for answers and the vote
  const canForce = isAdmin && (user?.role === 'teacher' || user?.role === 'admin')
  function handleForceNextPhase() {
    if (!confirm(t('force_next_phase_confirm'))) return
    sendMessage('chat', { content: `⏩ ${t('force_next_phase_chat')}` })
    sendMessage('next_phase', { force: true })
  }

  function handleStartVoting() {
    sendMessage('start_voting')
  }

  function handleVote(vote: 'accept' | 'reject') {
    sendMessage('submit_vote', { vote })
  }


  async function handleSummarize() {
    if (!sessionId || !token) return
    setSummarizing(true)
    setSummary(null)
    try {
      const res = await fetch(`${API_URL}/api/groups/${sessionId}/summary?locale=${locale}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      setSummary(data.ai_synthesis)
      sendMessage('chat', { content: `📊 ${t('summary_generated_chat')}` })
    } catch {
      setSummary(t('summary_error'))
    } finally {
      setSummarizing(false)
    }
  }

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
            {t('all_phases_title')}
          </h2>
          <p className="text-sm mb-8" style={{ color: 'var(--text-secondary)' }}>
            {t('all_phases_sub', { count: PHASE_ORDER.length })}<br />
            {t('responses_recorded', { count: userInteractions.length })}
          </p>

          {isAdmin && (
            <div className="mb-6 p-5 rounded-2xl" style={{ background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.25)' }}>
              <p className="text-sm font-semibold mb-3" style={{ color: '#a78bfa' }}>
                🛡️ {t('admin_access_title')}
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
                    {t('analyzing')}
                  </span>
                ) : `📊 ${t('generate_summary_btn')}`}
              </button>
            </div>
          )}

          {summary && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-6 p-5 rounded-2xl text-left"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
            >
              <h3 className="text-sm font-bold mb-2 text-purple-400">{t('collective_summary')}</h3>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>{summary}</p>
            </motion.div>
          )}

          {!isAdmin && (
            <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>
              {t('waiting_admin_summary')}
            </p>
          )}

          <button
            onClick={() => { reset(); router.push(`/${locale}/dashboard`) }}
            className="px-8 py-3 rounded-xl font-semibold text-sm text-white transition-all"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-muted)', color: 'var(--text-secondary)' }}
          >
            {t('leave_session')}
          </button>
        </motion.div>
      </div>
    )
  }

  return (
    <SessionStoreContext.Provider value={useGroupSessionStore}>
    <div className="min-h-screen flex flex-col md:flex-row" style={{ background: 'var(--bg-base)' }}>

      {/* ── LEFT: Card + Individual Answer ── */}
      <main className="flex-1 flex flex-col items-center px-4 pt-6 pb-8 border-r overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>

        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 -z-10 transition-all duration-1000"
          style={{ background: `radial-gradient(ellipse 60% 40% at 50% 0%, ${cfg.glow}, transparent 60%), var(--bg-base)` }}
        />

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
            {isUploading && <span className="text-xs text-neutral-500">{t('uploading')}</span>}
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
                ? <><Square fill="currentColor" size={10} className="mr-1 inline animate-pulse text-red-500" /> {t('stop_rec')}</>
                : <><Mic size={14} className="mr-1 inline" /> {t('rec')}</>}
            </button>
            <span className="text-xs px-3 py-1.5 rounded-full" style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
              <Users size={14} className="mr-1 inline" /> {participants.length}
            </span>
          </div>
        </header>

        <div className="w-full max-w-5xl">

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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {currentCard && (
              <AnimatePresence mode="wait">
                <motion.article
                key={currentCard.id}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 300, damping: 28 }}
                className="relative z-[3] flex min-h-[440px] w-full flex-col justify-between overflow-hidden rounded-[26px] border bg-[var(--paper)] px-7 py-7 shadow-[0_16px_36px_-12px_rgba(44,38,32,0.22)] sm:px-8"
                style={{ borderColor: 'var(--line)' }}
              >
                <div aria-hidden className="absolute left-0 right-0 top-0 h-[7px]" style={{ background: cfg.color }} />

                <div className="mb-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[9px] text-[15px] font-semibold text-white" style={{ background: cfg.color }}>
                      {cfg.icon}
                    </span>
                    <div>
                      <div className="text-[13px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                        {cfg.label}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="relative mb-4 flex-1">
                  <div aria-hidden className="absolute right-0 top-0 h-32 w-32 rounded-full opacity-20" style={{ background: `radial-gradient(circle at top right, ${cfg.color}, transparent 70%)` }} />
                  <div className="flex items-start justify-between gap-4">
                    <div className="relative text-[clamp(20px,2.6vw,26px)] leading-[1.35] tracking-[-0.01em]" style={{ color: 'var(--text-primary)' }}>
                      {currentCard.translations?.[locale] || currentCard.question_text}
                    </div>
                    <button
                      onClick={handleEnlightenMe}
                      className="flex-shrink-0 flex items-center justify-center w-11 h-11 rounded-full bg-orange-100 text-orange-500 hover:bg-orange-200 hover:scale-105 transition-transform shadow-sm"
                      title={t('enlighten_me_tooltip')}
                    >
                      <span className="text-xl">💡</span>
                    </button>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[12.5px] leading-[1.5]" style={{ color: 'var(--text-muted)' }}>
                    <b>{t('strategy_label')}</b> {cfg.label}
                  </div>
                </div>
              </motion.article>
            </AnimatePresence>
          )}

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
                      {canForce && (
                        <button
                          onClick={handleForceNextPhase}
                          className="w-full py-2.5 rounded-xl text-xs font-semibold transition-all hover:opacity-80"
                          style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-muted)', color: 'var(--text-secondary)' }}
                        >
                          ⏩ {t('force_next_phase')}
                        </button>
                      )}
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
                              {t('you_voted')} {groupVotes[clientId!] === 'accept' ? <ThumbsUp size={16} className="inline ml-1" /> : <ThumbsDown size={16} className="inline ml-1" />}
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
                        {groupJustificationText || <span className="opacity-50">{t('admin_writing_justification')}</span>}
                      </div>
                      
                      {groupPhaseState === 'voting' && !groupVotes[clientId!] ? (
                        <div className="flex gap-3 mt-2">
                          <button
                            onClick={() => handleVote('accept')}
                            className="flex-1 py-3 rounded-xl font-bold text-sm text-white"
                            style={{ background: '#10b981' }}
                          >
                            <Check size={16} className="mr-1 inline" /> {t('accept_btn')}
                          </button>
                          <button
                            onClick={() => handleVote('reject')}
                            className="flex-1 py-3 rounded-xl font-bold text-sm text-white"
                            style={{ background: '#ef4444' }}
                          >
                            <X size={16} className="mr-1 inline" /> {t('reject_btn')}
                          </button>
                        </div>
                      ) : groupPhaseState === 'voting' && groupVotes[clientId!] ? (
                        <div className="text-center text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
                          {t('you_voted')} {groupVotes[clientId!] === 'accept' ? '👍' : '👎'}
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
                <div>
                  <label className="block text-xs mb-2 uppercase tracking-wide font-semibold" style={{ color: cfg.color }}>
                    {t('your_answer')} <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <textarea
                    id="group-answer"
                    value={currentAnswer}
                    onChange={e => setCurrentAnswer(e.target.value)}
                    placeholder={t('answer_placeholder')}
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

                <div>
                  <label className="block text-xs mb-2 uppercase tracking-wide font-semibold" style={{ color: 'var(--text-muted)' }}>
                    {t('questions_raised')} <span style={{ color: 'var(--text-muted)' }}>({t('optional')})</span>
                  </label>
                  <textarea
                    id="group-questions"
                    value={currentQuestions}
                    onChange={e => setCurrentQuestions(e.target.value)}
                    placeholder={t('questions_placeholder')}
                    rows={2}
                    className="w-full p-4 rounded-2xl text-sm resize-y focus:outline-none transition-all"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                </div>

                <div>
                  <label className="block text-xs mb-2 uppercase tracking-wide font-semibold" style={{ color: 'var(--text-muted)' }}>
                    {t('card_evaluation')} <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <div className="flex gap-3">
                    <RatingPill
                      active={currentRating === 'like'}
                      disabled={false}
                      label={t('like_label')}
                      icon={<ThumbsUp size={22} strokeWidth={2.5} />}
                      activeColor="#10b981"
                      onClick={() => setCurrentRating(currentRating === 'like' ? 'none' : 'like')}
                    />
                    <RatingPill
                      active={currentRating === 'dislike'}
                      disabled={false}
                      label={t('dislike_label')}
                      icon={<ThumbsDown size={22} strokeWidth={2.5} />}
                      activeColor="#ef4444"
                      onClick={() => setCurrentRating(currentRating === 'dislike' ? 'none' : 'dislike')}
                    />
                  </div>
                </div>

                {!isFormValid && (currentAnswer.trim() || currentRating !== 'none') && (
                  <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>
                    {!currentAnswer.trim() && `${t('error_answer_required')} `}
                    {currentRating === 'none' && t('error_rating_required')}
                  </p>
                )}

                <div className="mt-6 flex flex-col sm:flex-row items-center gap-3">
                  <motion.button
                    id="btn-stuck-group"
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setIsCoachMenuOpen(true)}
                    className="w-full sm:w-auto rounded-full border px-5 py-3.5 text-sm font-bold transition-all shadow-sm"
                    style={{ background: '#eff6ff', borderColor: '#bfdbfe', color: '#2563eb' }}
                  >
                    <Brain size={18} className="mr-2 inline" /> {t('stuck_btn')}
                  </motion.button>

                  <div className="flex-1 flex gap-3 w-full">
                    <motion.button
                      whileHover={{ scale: isFormValid ? 1.02 : 1 }}
                      whileTap={{ scale: isFormValid ? 0.97 : 1 }}
                      onClick={handleSubmitAnswer}
                      disabled={!isFormValid}
                      className="w-full py-3.5 rounded-full font-bold text-sm text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{
                        background: isFormValid
                          ? `linear-gradient(135deg, ${cfg.color}dd, ${cfg.color})`
                          : 'var(--bg-elevated)',
                        boxShadow: isFormValid ? `0 4px 20px ${cfg.glow}` : 'none',
                        color: isFormValid ? '#fff' : 'var(--text-muted)',
                        border: isFormValid ? 'none' : '1px solid var(--border-muted)',
                      }}
                    >
                      <Check size={18} className="mr-2 inline" /> {t('submit_answer_btn')}
                    </motion.button>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="submitted"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="mb-6"
              >
                <div
                  className="p-6 rounded-2xl text-center mb-4"
                  style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.3)' }}
                >
                  <div className="text-3xl mb-2">✅</div>
                  <p className="font-semibold" style={{ color: '#10b981' }}>{t('response_saved')}</p>
                  <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                    {t('proceed_next')}
                  </p>
                </div>

                {isAdmin ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex gap-3">
                      <button
                        onClick={handleNextCard}
                        className="flex-1 py-3.5 rounded-2xl font-semibold text-sm transition-all"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-muted)', color: 'var(--text-secondary)' }}
                      >
                        {t('another_card')}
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
                          ? t('finish_term')
                          : t('finish_phase_btn')}
                      </button>
                    </div>
                    {participantsSubmitted.length < participants.length && (
                      <p className="text-center text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                        {t('waiting_answers', { submitted: participantsSubmitted.length, total: participants.length })}
                      </p>
                    )}
                    {participantsSubmitted.length < participants.length && canForce && (
                      <button
                        onClick={handleForceNextPhase}
                        className="w-full py-2.5 rounded-xl text-xs font-semibold transition-all hover:opacity-80"
                        style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-muted)', color: 'var(--text-secondary)' }}
                      >
                        ⏩ {t('force_next_phase')}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl text-center text-sm font-semibold" style={{ color: 'var(--text-muted)', background: 'var(--bg-elevated)' }}>
                    {t('waiting_admin_next')}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          </div>
        </div>
      </main>

      {/* ── RIGHT: Group Chat ── */}
      <aside className="w-full md:w-80 flex flex-col h-[50vh] md:h-screen" style={{ background: 'var(--bg-surface)' }}>
        <div className="p-4 border-b text-sm font-semibold text-center" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
          {t('group_chat_title')}
        </div>

        <div ref={chatRef} className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {chatMessages.length === 0 && (
            <p className="text-xs text-center mt-6" style={{ color: 'var(--text-muted)' }}>
              {t('empty_chat')}
            </p>
          )}
          {chatMessages.map(msg => {
            const isMe = msg.sender_id === clientId
            return (
              <div key={msg.id} className={`flex flex-col max-w-[85%] ${isMe ? 'self-end items-end' : 'self-start items-start'}`}>
                <span className="text-[10px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  {isMe ? t('you') : t('participant')}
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

      {/* ── AI Agent Modals ── */}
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
    </SessionStoreContext.Provider>
  )
}

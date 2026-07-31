'use client'

import { useEffect, useState, useRef } from 'react'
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
} from '@/store/useSessionStore'
import { useAudioRecorder } from '@/lib/useAudioRecorder'
import type { CardPhase } from '@/types'

const PHASE_CONFIG: Record<CardPhase, { color: string; glow: string; border: string; icon: string; label: string }> = {
  problem_focused: { color: '#f59e0b', glow: 'rgba(245,158,11,0.25)', border: 'rgba(245,158,11,0.45)', icon: '🔍', label: 'Problem-Focused' },
  solution_focused: { color: '#06b6d4', glow: 'rgba(6,182,212,0.25)', border: 'rgba(6,182,212,0.45)', icon: '⚡', label: 'Solution-Focused' },
  continuous_development: { color: '#10b981', glow: 'rgba(16,185,129,0.25)', border: 'rgba(16,185,129,0.45)', icon: '🌱', label: 'Continuous Development' },
}

export default function GroupPage() {
  const t = useTranslations('group')
  const tNav = useTranslations('nav')
  const locale = useLocale()
  const router = useRouter()
  const searchParams = useSearchParams()
  
  // Read BOTH ids from URL: sessionId for tracking interactions, workshopId for WS auth
  const sessionId = searchParams.get('sessionId') || searchParams.get('id')
  const workshopId = searchParams.get('workshopId')

  // Group WS Store
  const { 
    connect, disconnect, isConnected, participants, chatMessages, 
    sharedAnswer, setSharedAnswer, sendMessage, clientId 
  } = useGroupStore()

  // Session Store (for cards)
  const {
    cards, currentPhase, phaseCardIndices, setSession, setCards,
    getCurrentCard, getCurrentPhaseIndex, goToNextCard, goToNextPhase,
    reset
  } = useSessionStore()

  const [loadingCards, setLoadingCards] = useState(!cards)
  const [chatInput, setChatInput] = useState('')
  const chatRef = useRef<HTMLDivElement>(null)

  // Audio Recorder
  const { isRecording, isUploading, startRecording, stopRecording, error: audioError } = useAudioRecorder(sessionId)

  // 1. Initialize session and connection
  useEffect(() => {
    if (!sessionId || !workshopId) {
      router.replace(`/${locale}/dashboard`)
      return
    }

    const { token } = useAuthStore.getState()
    if (!token) {
      router.replace(`/${locale}/login`)
      return
    }

    // Track interactions against the session ID
    setSession(sessionId)
    
    // Authenticate the WS using the WORKSHOP ID (membership check is on the workshop)
    connect(workshopId, token)
    
    return () => {
      disconnect()
    }
  }, [sessionId, workshopId, locale, router, setSession, connect, disconnect])

  // 2. Load cards
  useEffect(() => {
    if (!cards) {
      fetchCards()
        .then(c => { setCards(c); setLoadingCards(false) })
        .catch(() => setLoadingCards(false))
    } else {
      setLoadingCards(false)
    }
  }, [cards, setCards])

  // 3. Auto-scroll chat
  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight
    }
  }, [chatMessages])

  // 4. Sync events from WS to Session Store
  useEffect(() => {
    const handleNextCard = () => goToNextCard(0)
    const handleNextPhase = () => goToNextPhase(0)
    
    window.addEventListener('group_draw_card', handleNextCard)
    window.addEventListener('group_next_phase', handleNextPhase)
    return () => {
      window.removeEventListener('group_draw_card', handleNextCard)
      window.removeEventListener('group_next_phase', handleNextPhase)
    }
  }, [goToNextCard, goToNextPhase])

  // Handlers
  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    sendMessage('chat', { content: chatInput.trim() })
    setChatInput('')
  }

  const handleSharedAnswerChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setSharedAnswer(e.target.value)
  }

  const handleHostNextCard = () => {
    sendMessage('draw_card')
    goToNextCard(0)
  }

  const handleHostNextPhase = async () => {
    const phaseIdx = getCurrentPhaseIndex()
    const isLast = phaseIdx === PHASE_ORDER.length - 1
    
    if (isLast) {
      // Complete Session
      try {
        const interactions = useSessionStore.getState().userInteractions
        await completeSession(sessionId!, interactions)
        router.push(`/${locale}/complete?groupId=${sessionId}`)
      } catch (err) {
        console.error("Failed to complete group session", err)
      }
    } else {
      sendMessage('next_phase')
      goToNextPhase(0)
    }
  }

  // Render guards
  if (!sessionId) return null
  
  if (loadingCards || !isConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center flex-col gap-4" style={{ background: 'var(--bg-base)' }}>
        <p style={{ color: 'var(--text-secondary)' }}>{t('waiting')}</p>
      </div>
    )
  }

  const currentCard = getCurrentCard()
  const cfg = PHASE_CONFIG[currentPhase]

  return (
    <div className="min-h-screen flex flex-col md:flex-row" style={{ background: 'var(--bg-base)' }}>
      {/* ── LEFT: Collaborative Board ── */}
      <main className="flex-1 flex flex-col items-center px-4 pt-6 pb-8 border-r overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
        
        <header className="w-full max-w-2xl flex justify-between items-center mb-6">
          <button onClick={() => { reset(); router.push(`/${locale}/lobby`) }} className="text-sm text-neutral-500 hover:text-neutral-300">
            {tNav('back')}
          </button>
          <div className="flex items-center gap-4">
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
            {joinCode && (
              <span className="text-xs px-3 py-1.5 rounded-full hidden sm:inline-block" style={{ background: 'rgba(124,58,237,0.1)', color: '#a78bfa', border: '1px solid rgba(124,58,237,0.3)' }}>
                Code: {joinCode}
              </span>
            )}
            <span className="text-xs px-3 py-1.5 rounded-full hidden sm:inline-block" style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
              {t('participants', { count: participants.length })}
            </span>
          </div>
        </header>

        <div className="w-full max-w-2xl">
          {currentCard && (
            <AnimatePresence mode="wait">
              <motion.article
                key={currentCard.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="relative rounded-3xl p-8 mb-6"
                style={{
                  background: `radial-gradient(ellipse at top right, ${cfg.glow}, var(--bg-surface) 60%)`,
                  border: `1px solid ${cfg.border}`,
                  minHeight: 220,
                }}
              >
                <div className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full mb-6" style={{ background: `${cfg.color}20`, color: cfg.color }}>
                  <span>{cfg.icon}</span> <span>{cfg.label}</span>
                </div>
                <blockquote className="text-xl font-semibold leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                  "{currentCard.question_text}"
                </blockquote>
              </motion.article>
            </AnimatePresence>
          )}

          {/* Collaborative Textarea */}
          <div className="mb-6">
            <label className="block text-xs mb-2 uppercase tracking-wide font-semibold" style={{ color: cfg.color }}>
              {t('shared_answer')}
            </label>
            <textarea
              value={sharedAnswer}
              onChange={handleSharedAnswerChange}
              placeholder="Start typing... Everyone sees this instantly."
              className="w-full h-40 p-5 rounded-3xl text-sm resize-none focus:outline-none transition-all"
              style={{
                background: 'var(--bg-elevated)',
                border: `1px solid ${cfg.border}`,
                color: 'var(--text-primary)',
                boxShadow: `0 0 15px ${cfg.glow}`
              }}
            />
          </div>

          <div className="flex gap-3">
            <button
              onClick={handleHostNextCard}
              className="flex-1 py-4 rounded-2xl font-semibold text-sm transition-all hover:bg-neutral-800"
              style={{ border: '1px solid var(--border-muted)', color: 'var(--text-secondary)' }}
            >
              {t('draw_card')}
            </button>
            <button
              onClick={handleHostNextPhase}
              className="flex-1 py-4 rounded-2xl font-semibold text-sm text-white transition-all"
              style={{ background: `linear-gradient(135deg, ${cfg.color}dd, ${cfg.color})`, boxShadow: `0 4px 20px ${cfg.glow}` }}
            >
              {getCurrentPhaseIndex() === PHASE_ORDER.length - 1 ? t('finish') : "Next Phase"}
            </button>
          </div>
        </div>
      </main>

      {/* ── RIGHT: Chat Sidebar ── */}
      <aside className="w-full md:w-80 flex flex-col h-[50vh] md:h-screen" style={{ background: 'var(--bg-surface)' }}>
        <div className="p-4 border-b text-sm font-semibold text-center" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
          Team Chat
        </div>
        
        <div ref={chatRef} className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {chatMessages.map(msg => {
            const isMe = msg.sender_id === clientId
            return (
              <div key={msg.id} className={`flex flex-col max-w-[85%] ${isMe ? 'self-end items-end' : 'self-start items-start'}`}>
                <span className="text-[10px] text-neutral-500 mb-1">{isMe ? 'You' : `User ${msg.sender_id}`}</span>
                <div 
                  className="px-3 py-2 rounded-2xl text-sm"
                  style={{
                    background: isMe ? '#7c3aed' : 'var(--bg-elevated)',
                    color: isMe ? '#fff' : 'var(--text-primary)',
                    border: isMe ? 'none' : '1px solid var(--border-subtle)'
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
            onChange={(e) => setChatInput(e.target.value)}
            placeholder={t('chat_placeholder')}
            className="flex-1 px-4 py-2 rounded-full text-sm focus:outline-none"
            style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
          />
          <button type="submit" disabled={!chatInput.trim()} className="px-4 py-2 rounded-full text-sm font-semibold bg-white text-black disabled:opacity-50">
            {t('send')}
          </button>
        </form>
      </aside>
    </div>
  )
}

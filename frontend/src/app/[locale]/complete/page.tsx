'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { motion, type Variants } from 'framer-motion'
import { useSessionStore } from '@/store/useSessionStore'
import { useAuthStore } from '@/store/useAuthStore'
import { completeSession, fetchCards } from '@/lib/api'
import type { CardPhase } from '@/types'

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.15 } },
}
const item: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.6 } },
}

export default function CompletePage() {
  const t = useTranslations('complete')
  const tNav = useTranslations('nav')
  const locale = useLocale()
  const router = useRouter()
  const { userInteractions, sessionId, phaseEvaluations, isCompleted, reset, cards, setCards } = useSessionStore()
  const { isAuthenticated } = useAuthStore()

  const [submitting, setSubmitting] = useState(false)
  const [hasSubmittedEvals, setHasSubmittedEvals] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isHydrated, setIsHydrated] = useState(false)

  useEffect(() => {
    setIsHydrated(true)
  }, [])

  // If cards were cleared (e.g. after page refresh), re-fetch so findCard() works
  useEffect(() => {
    if (!cards) {
      fetchCards().then(setCards).catch(() => {})
    }
  }, [cards, setCards])

  // Guard: Redirect home only if there are no interactions and session is incomplete
  useEffect(() => {
    if (!isHydrated) return
    if (!isCompleted && !sessionId && userInteractions.length === 0) {
      router.replace(`/${locale}`)
    }
  }, [isHydrated, isCompleted, sessionId, userInteractions.length, router, locale])

  // Evaluation states
  const [postConf, setPostConf] = useState<number>(5)
  const [postSat, setPostSat] = useState<number>(5)
  const [postLoad, setPostLoad] = useState<number>(5)

  const totalCards = userInteractions.length
  const liked = userInteractions.filter((i) => i.rating === 'like').length
  const disliked = userInteractions.filter((i) => i.rating === 'dislike').length
  const totalTime = userInteractions.reduce((acc, i) => acc + i.time_spent_seconds, 0)
  const avgTime = totalCards > 0 ? Math.round(totalTime / totalCards) : 0

  async function handleSubmitEvals() {
    setSubmitting(true)
    setError(null)
    try {
      if (sessionId) {
        await completeSession(sessionId, userInteractions, phaseEvaluations, {
          post_confidence: postConf !== null && postConf !== undefined ? Number(postConf) : 5,
          post_satisfaction: postSat !== null && postSat !== undefined ? Number(postSat) : 5,
          post_cognitive_load: postLoad !== null && postLoad !== undefined ? Number(postLoad) : 5,
        })
      }
      setHasSubmittedEvals(true)
    } catch (e: any) {
      if (e.message?.includes('409') || e.message?.includes('already been completed')) {
        // Already saved (double submit / refresh) — just show the results
        setHasSubmittedEvals(true)
      } else {
        console.error('Error completing session in handleSubmitEvals:', e)
        setError(t('save_error', { fallback: 'Erreur lors de la sauvegarde. Veuillez réessayer.' }))
      }
    } finally {
      setSubmitting(false)
    }
  }

  function handleStartOver() {
    reset()
    if (isAuthenticated) {
      router.push(`/${locale}/dashboard`)
    } else {
      router.push(`/${locale}`)
    }
  }

  // Helper to look up a card from store along with its translation dictionary
  function findCard(cardId: string, phase: string) {
    if (!cards) return null
    const phaseCards = (cards[phase as CardPhase] ?? []) as {
      id: string
      question_text: string
      translations?: Record<string, string>
    }[]
    return phaseCards.find((c) => c.id === cardId) ?? null
  }

  if (!isHydrated) return null

  if (!hasSubmittedEvals) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: 'var(--bg-base)' }}>
        <motion.div 
          className="max-w-md w-full p-8 rounded-3xl"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="text-4xl text-center mb-4">🏁</div>
          <h2 className="text-2xl font-bold mb-6 text-center">
            {t('final_eval_title', { fallback: 'Évaluation Finale' })}
          </h2>
          
          <div className="flex flex-col gap-8 mb-8">
            {/* Confidence */}
            <div>
              <p className="text-sm font-semibold mb-2">
                {t('final_confidence_label', { fallback: 'Confiance Finale (0-10)' })}
              </p>
              <input type="range" min="0" max="10" step="1" value={postConf} onChange={e => setPostConf(Number(e.target.value))} className="w-full accent-purple-500" />
              <div className="flex justify-between text-xs mt-1 text-neutral-500">
                <span>0</span><span>{postConf}</span><span>10</span>
              </div>
            </div>
            {/* Satisfaction */}
            <div>
              <p className="text-sm font-semibold mb-2">
                {t('global_satisfaction_label', { fallback: 'Satisfaction globale (0-10)' })}
              </p>
              <input type="range" min="0" max="10" step="1" value={postSat} onChange={e => setPostSat(Number(e.target.value))} className="w-full accent-green-500" />
              <div className="flex justify-between text-xs mt-1 text-neutral-500">
                <span>0</span><span>{postSat}</span><span>10</span>
              </div>
            </div>
            {/* Cognitive Load */}
            <div>
              <p className="text-sm font-semibold mb-2">
                {t('cognitive_load_label', { fallback: 'Charge Cognitive (0-10)' })}
              </p>
              <input type="range" min="0" max="10" step="1" value={postLoad} onChange={e => setPostLoad(Number(e.target.value))} className="w-full accent-orange-500" />
              <div className="flex justify-between text-xs mt-1 text-neutral-500">
                <span>0 ({t('low', { fallback: 'Faible' })})</span>
                <span>{postLoad}</span>
                <span>10 ({t('high', { fallback: 'Élevée' })})</span>
              </div>
            </div>
          </div>

          {error && <p className="text-red-500 text-sm mb-4 text-center">{error}</p>}

          <button 
            onClick={handleSubmitEvals}
            disabled={submitting}
            className="w-full py-3 rounded-xl font-bold text-white transition-all disabled:opacity-50"
            style={{ background: 'var(--primary)', boxShadow: '0 4px 14px rgba(124,58,237,0.3)' }}
          >
            {submitting ? t('saving', { fallback: 'Enregistrement...' }) : t('validate_and_see_results', { fallback: 'Valider et voir les résultats' })}
          </button>
        </motion.div>
      </div>
    )
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-16" style={{ background: 'var(--bg-base)' }}>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 60% 50% at 50% 40%, rgba(124,58,237,0.15), transparent 60%), var(--bg-base)',
        }}
      />

      <motion.div
        variants={container}
        initial="hidden"
        animate="show"
        className="w-full max-w-lg text-center"
      >
        <motion.div
          variants={item}
          className="text-7xl mb-6"
          animate={{ scale: [1, 1.1, 1] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        >
          🎉
        </motion.div>

        <motion.h1
          variants={item}
          className="text-4xl sm:text-5xl font-extrabold mb-4"
          style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}
        >
          {t('title').split(' ')[0]}{' '}
          <span
            style={{
              background: 'linear-gradient(135deg, #7c3aed, #a78bfa)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
            }}
          >
            {t('title').split(' ').slice(1).join(' ')}
          </span>
        </motion.h1>

        <motion.p
          variants={item}
          className="text-lg mb-10 leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
        >
          {t('subtitle')}
        </motion.p>

        {totalCards > 0 && (
          <motion.div variants={item} className="grid grid-cols-2 gap-4 mb-10">
            {[
              { label: t('cards_reviewed'), value: totalCards, icon: '🃏' },
              { label: t('avg_time'), value: `${avgTime}s`, icon: '⏱️' },
              { label: t('liked'), value: liked, icon: '👍' },
              { label: t('disliked'), value: disliked, icon: '👎' },
            ].map(({ label, value, icon }) => (
              <div
                key={label}
                className="rounded-2xl p-5 text-left"
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="text-2xl mb-1">{icon}</div>
                <div
                  className="text-2xl font-bold mb-0.5"
                  style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}
                >
                  {value}
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {label}
                </div>
              </div>
            ))}
          </motion.div>
        )}

        {totalCards > 0 && (
          <motion.div variants={item} className="mb-10 text-left">
            <h2 className="text-2xl font-bold mb-4" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
              {t('review_title')}
            </h2>
            <div className="flex flex-col gap-4">
              {userInteractions.map((interaction, idx) => {
                const card = findCard(interaction.card_id, interaction.phase)

                // Resolution priority: 1) Active locale translation -> 2) Stored interaction question -> 3) Base question -> 4) Fallback label
                const questionText =
                  card?.translations?.[locale] ||
                  interaction.question_text ||
                  card?.question_text ||
                  `[${interaction.phase} – carte ${interaction.card_id.slice(0, 8)}]`

                return (
                  <div 
                    key={`${interaction.card_id}-${idx}`}
                    className="p-5 rounded-2xl"
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)'
                    }}
                  >
                    <div className="flex justify-between items-start gap-4 mb-3">
                      <p className="font-semibold text-base leading-snug" style={{ color: 'var(--text-primary)' }}>
                        {questionText}
                      </p>
                      <div 
                        className="flex-shrink-0 text-lg px-2 py-1 rounded-lg"
                        style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}
                        title={interaction.rating === 'like' ? t('marked_useful', { fallback: 'Utile' }) : t('marked_not_useful', { fallback: 'Pas utile' })}
                      >
                        {interaction.rating === 'like' ? '👍' : '👎'}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}>
                      <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>
                        {interaction.user_answer || <span className="italic opacity-50">{t('no_answer')}</span>}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </motion.div>
        )}

        <motion.button
          id="start-over-btn"
          variants={item}
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.97 }}
          onClick={handleStartOver}
          className="px-10 py-4 rounded-2xl font-semibold text-white w-full sm:w-auto"
          style={{
            background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
            boxShadow: '0 4px 24px rgba(124,58,237,0.4)',
            fontFamily: 'var(--font-display)',
          }}
        >
          {isAuthenticated ? `← ${tNav('dashboard', { fallback: 'Tableau de bord' })}` : t('start_over')}
        </motion.button>

        <motion.p
          variants={item}
          className="mt-6 text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          {t('session_id', { fallback: 'ID de session' })}: <code className="font-mono">{sessionId ?? '—'}</code>
        </motion.p>
      </motion.div>
    </main>
  )
}
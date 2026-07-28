'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { motion, type Variants } from 'framer-motion'
import { useSessionStore } from '@/store/useSessionStore'

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.15 } },
}
const item: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.6 } },
}

export default function CompletePage() {
  const router = useRouter()
  const { userInteractions, sessionId, isCompleted, reset, cards } = useSessionStore()

  // Guard: if navigated here directly without a completed session, redirect home
  useEffect(() => {
    if (!isCompleted && !sessionId) {
      router.replace('/')
    }
  }, [isCompleted, sessionId, router])

  const totalCards = userInteractions.length
  const liked = userInteractions.filter((i) => i.rating === 'like').length
  const disliked = userInteractions.filter((i) => i.rating === 'dislike').length
  const totalTime = userInteractions.reduce((acc, i) => acc + i.time_spent_seconds, 0)
  const avgTime = totalCards > 0 ? Math.round(totalTime / totalCards) : 0

  function handleStartOver() {
    reset()
    router.push('/')
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-16" style={{ background: 'var(--bg-base)' }}>
      {/* Background */}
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
        {/* Celebration icon */}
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
          Session{' '}
          <span
            style={{
              background: 'linear-gradient(135deg, #7c3aed, #a78bfa)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
            }}
          >
            Complete
          </span>
        </motion.h1>

        <motion.p
          variants={item}
          className="text-lg mb-10 leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
        >
          You've completed all three phases of the C2PCT methodology. Your interactions have been
          saved and will help improve the system.
        </motion.p>

        {/* Stats grid */}
        {totalCards > 0 && (
          <motion.div variants={item} className="grid grid-cols-2 gap-4 mb-10">
            {[
              { label: 'Cards Reviewed', value: totalCards, icon: '🃏' },
              { label: 'Avg. Time per Card', value: `${avgTime}s`, icon: '⏱️' },
              { label: 'Liked', value: liked, icon: '👍' },
              { label: 'Disliked', value: disliked, icon: '👎' },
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

        {/* Q&A Review List */}
        {totalCards > 0 && (
          <motion.div variants={item} className="mb-10 text-left">
            <h2 className="text-2xl font-bold mb-4" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
              Your Session Review
            </h2>
            <div className="flex flex-col gap-4">
              {userInteractions.map((interaction, idx) => {
                const phaseCards = cards?.[interaction.phase] ?? []
                const card = phaseCards.find(c => c.id === interaction.card_id)
                const questionText = card?.question_text ?? 'Question text not found'
                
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
                        title={interaction.rating === 'like' ? 'Marked Useful' : 'Marked Not Useful'}
                      >
                        {interaction.rating === 'like' ? '👍' : '👎'}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}>
                      <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>
                        {interaction.user_answer || <span className="italic opacity-50">(No answer provided)</span>}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </motion.div>
        )}

        {/* CTA */}
        <motion.button
          id="start-over-btn"
          variants={item}
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.97 }}
          onClick={handleStartOver}
          className="px-10 py-4 rounded-2xl font-semibold text-white"
          style={{
            background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
            boxShadow: '0 0 40px rgba(124,58,237,0.4)',
            fontFamily: 'var(--font-display)',
          }}
        >
          Start a New Session →
        </motion.button>

        <motion.p
          variants={item}
          className="mt-6 text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          Session ID: <code className="font-mono">{sessionId ?? '—'}</code>
        </motion.p>
      </motion.div>
    </main>
  )
}

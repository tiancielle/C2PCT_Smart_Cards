'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { motion, type Variants } from 'framer-motion'
import { createSession } from '@/lib/api'
import { useSessionStore, PHASE_LABELS, PHASE_DESCRIPTIONS } from '@/store/useSessionStore'
import type { CardPhase } from '@/types'

// ─── Phase cards shown in the preview grid ───────────────────────────────────
const PHASES: { phase: CardPhase; icon: string; color: string; glow: string; border: string }[] = [
  {
    phase: 'problem_focused',
    icon: '🔍',
    color: '#f59e0b',
    glow: 'rgba(245,158,11,0.2)',
    border: 'rgba(245,158,11,0.4)',
  },
  {
    phase: 'solution_focused',
    icon: '⚡',
    color: '#06b6d4',
    glow: 'rgba(6,182,212,0.2)',
    border: 'rgba(6,182,212,0.4)',
  },
  {
    phase: 'continuous_development',
    icon: '🌱',
    color: '#10b981',
    glow: 'rgba(16,185,129,0.2)',
    border: 'rgba(16,185,129,0.4)',
  },
]

// ─── Animation variants ────────────────────────────────────────────────────────
const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.12 } },
}
const item: Variants = {
  hidden: { opacity: 0, y: 32 },
  show: { opacity: 1, y: 0, transition: { duration: 0.6 } },
}

// ─── Component ────────────────────────────────────────────────────────────────
export default function LandingPage() {
  const router = useRouter()
  const { setSession, reset } = useSessionStore()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleGetStarted() {
    try {
      setLoading(true)
      setError(null)
      reset() // Clear any existing session
      const { session_id } = await createSession()
      setSession(session_id)
      router.push('/cards')
    } catch {
      setError('Could not connect to the server. Make sure the backend is running.')
      setLoading(false)
    }
  }

  return (
    <main className="relative min-h-screen flex flex-col items-center justify-start overflow-hidden">
      {/* ── Animated background mesh ── */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 20% 20%, rgba(124,58,237,0.18) 0%, transparent 60%), ' +
            'radial-gradient(ellipse 60% 50% at 80% 80%, rgba(6,182,212,0.12) 0%, transparent 60%), ' +
            'radial-gradient(ellipse 50% 40% at 50% 100%, rgba(16,185,129,0.08) 0%, transparent 60%), ' +
            'var(--bg-base)',
        }}
      />

      {/* ── Floating orbs ── */}
      <motion.div
        aria-hidden
        className="pointer-events-none fixed"
        style={{
          top: '8%', left: '6%', width: 420, height: 420, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(124,58,237,0.15), transparent 70%)',
          filter: 'blur(60px)',
        }}
        animate={{ y: [0, -20, 0], x: [0, 12, 0] }}
        transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        aria-hidden
        className="pointer-events-none fixed"
        style={{
          bottom: '10%', right: '5%', width: 300, height: 300, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(6,182,212,0.12), transparent 70%)',
          filter: 'blur(50px)',
        }}
        animate={{ y: [0, 18, 0], x: [0, -10, 0] }}
        transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut', delay: 2 }}
      />

      {/* ── Nav bar ── */}
      <motion.nav
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="w-full flex items-center justify-between px-8 py-6 max-w-6xl mx-auto"
      >
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #a78bfa)' }}
          >
            C2
          </div>
          <span className="font-semibold tracking-tight" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
            C2PCT Smart Cards
          </span>
        </div>
        <span
          className="text-xs px-3 py-1.5 rounded-full"
          style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}
        >
          Beta · Data Collection
        </span>
      </motion.nav>

      {/* ── Hero ── */}
      <motion.section
        variants={container}
        initial="hidden"
        animate="show"
        className="flex flex-col items-center text-center px-6 pt-12 pb-20 max-w-4xl mx-auto"
      >
        <motion.div variants={item}>
          <span
            className="inline-flex items-center gap-2 text-xs font-medium px-4 py-1.5 rounded-full mb-8"
            style={{
              background: 'rgba(124,58,237,0.15)',
              color: '#a78bfa',
              border: '1px solid rgba(124,58,237,0.3)',
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse" />
            Computational Thinking Methodology
          </span>
        </motion.div>

        <motion.h1
          variants={item}
          className="text-5xl sm:text-6xl lg:text-7xl font-extrabold leading-tight mb-6"
          style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.03em' }}
        >
          Think{' '}
          <span
            style={{
              background: 'linear-gradient(135deg, #7c3aed 0%, #a78bfa 50%, #06b6d4 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
            }}
          >
            Deeper.
          </span>
          <br />
          Solve Better.
        </motion.h1>

        <motion.p
          variants={item}
          className="text-lg sm:text-xl max-w-2xl leading-relaxed mb-12"
          style={{ color: 'var(--text-secondary)' }}
        >
          The C2PCT Card Deck is a structured methodology that guides you through{' '}
          <strong style={{ color: 'var(--text-primary)' }}>Problem Framing</strong>,{' '}
          <strong style={{ color: 'var(--text-primary)' }}>Solution Design</strong>, and{' '}
          <strong style={{ color: 'var(--text-primary)' }}>Continuous Development</strong> —
          one card at a time.
        </motion.p>

        <motion.div variants={item} className="flex flex-col items-center gap-4">
          <motion.button
            id="get-started-btn"
            onClick={handleGetStarted}
            disabled={loading}
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.97 }}
            className="relative px-10 py-4 rounded-2xl text-base font-semibold text-white disabled:opacity-70 disabled:cursor-not-allowed"
            style={{
              background: loading
                ? 'rgba(124,58,237,0.6)'
                : 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)',
              boxShadow: '0 0 40px rgba(124,58,237,0.45), 0 4px 24px rgba(0,0,0,0.4)',
              fontFamily: 'var(--font-display)',
              minWidth: 220,
            }}
          >
            {loading ? (
              <span className="flex items-center gap-3 justify-center">
                <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Starting session…
              </span>
            ) : (
              'Get Started →'
            )}
          </motion.button>

          {error && (
            <p className="text-sm px-4 py-2 rounded-lg" style={{ color: '#f87171', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)' }}>
              {error}
            </p>
          )}

          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            No account required · Your session is anonymous
          </p>
        </motion.div>
      </motion.section>

      {/* ── Phase cards grid ── */}
      <motion.section
        variants={container}
        initial="hidden"
        animate="show"
        className="w-full max-w-5xl mx-auto px-6 pb-24"
      >
        <motion.p
          variants={item}
          className="text-center text-sm font-medium mb-8 uppercase tracking-widest"
          style={{ color: 'var(--text-muted)' }}
        >
          Three phases of thinking
        </motion.p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {PHASES.map(({ phase, icon, color, glow, border }, i) => (
            <motion.div
              key={phase}
              variants={item}
              whileHover={{ y: -4, scale: 1.02 }}
              className="relative rounded-2xl p-6 cursor-default"
              style={{
                background: `radial-gradient(ellipse at top left, ${glow}, var(--bg-surface) 70%)`,
                border: `1px solid ${border}`,
                boxShadow: `0 8px 32px ${glow}`,
              }}
            >
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center text-xl mb-4"
                style={{ background: `${glow}`, border: `1px solid ${border}` }}
              >
                {icon}
              </div>
              <div
                className="text-xs font-semibold uppercase tracking-widest mb-2"
                style={{ color }}
              >
                Phase {i + 1}
              </div>
              <h3
                className="text-base font-bold mb-2"
                style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}
              >
                {PHASE_LABELS[phase]}
              </h3>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {PHASE_DESCRIPTIONS[phase]}
              </p>
            </motion.div>
          ))}
        </div>
      </motion.section>

      {/* ── Footer ── */}
      <footer className="mt-auto w-full text-center pb-8 pt-4">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          C2PCT Smart Cards · Beta · Data Collection Phase
        </p>
      </footer>
    </main>
  )
}

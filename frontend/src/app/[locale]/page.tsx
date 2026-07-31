'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { motion, type Variants } from 'framer-motion'
import { createSession } from '@/lib/api'
import { useSessionStore, PHASE_LABELS, PHASE_DESCRIPTIONS } from '@/store/useSessionStore'
import { useAuthStore } from '@/store/useAuthStore'
import type { CardPhase } from '@/types'

const PHASES: { phase: CardPhase; icon: string; color: string; glow: string; border: string }[] = [
  { phase: 'problem_focused', icon: '🔍', color: '#f59e0b', glow: 'rgba(245,158,11,0.2)', border: 'rgba(245,158,11,0.4)' },
  { phase: 'solution_focused', icon: '⚡', color: '#06b6d4', glow: 'rgba(6,182,212,0.2)', border: 'rgba(6,182,212,0.4)' },
  { phase: 'continuous_development', icon: '🌱', color: '#10b981', glow: 'rgba(16,185,129,0.2)', border: 'rgba(16,185,129,0.4)' },
]

const container: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.12 } } }
const item: Variants = { hidden: { opacity: 0, y: 28 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.25, 0.1, 0.25, 1] } } }
const cardAnim: Variants = { hidden: { opacity: 0, y: 32, scale: 0.96 }, show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease: [0.25, 0.1, 0.25, 1] } } }

export default function LocaleLandingPage() {
  const t = useTranslations('landing')
  const locale = useLocale()
  const router = useRouter()
  const { setSession } = useSessionStore()
  const { isAuthenticated } = useAuthStore()
  const [loading, setLoading] = useState(false)

  async function handleStart() {
    setLoading(true)
    try {
      const session = await createSession()
      setSession(session.session_id)
      router.push(`/${locale}/cards`)
    } catch {
      router.push(`/${locale}/cards`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen relative overflow-hidden" style={{ background: 'var(--bg-base)' }}>
      {/* Background */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10" style={{
        background: 'radial-gradient(ellipse 80% 60% at 50% -10%, rgba(124,58,237,0.18), transparent 60%), radial-gradient(ellipse 50% 40% at 80% 70%, rgba(6,182,212,0.08), transparent 50%), var(--bg-base)',
      }} />

      {/* Header */}
      <header className="flex items-center justify-between px-6 py-5 max-w-7xl mx-auto">
        <div className="flex items-center gap-2">
          <span className="text-2xl">🃏</span>
          <span className="font-bold text-lg" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>C2PCT</span>
        </div>
        <div className="flex items-center gap-3">
          {/* Locale switcher */}
          <div className="hidden sm:flex items-center gap-1">
            {['en', 'fr', 'es', 'ar'].map((loc) => (
              <Link key={loc} href={`/${loc}`} className="text-xs px-2 py-1 rounded-lg transition-all" style={{
                background: locale === loc ? 'rgba(124,58,237,0.2)' : 'transparent',
                color: locale === loc ? '#a78bfa' : 'var(--text-muted)',
                border: locale === loc ? '1px solid rgba(124,58,237,0.4)' : '1px solid transparent',
              }}>
                {loc.toUpperCase()}
              </Link>
            ))}
          </div>

          {isAuthenticated ? (
            <Link href={`/${locale}/dashboard`} className="text-sm px-4 py-2 rounded-xl font-medium transition-all hover:opacity-80" style={{
              background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
              color: 'white',
              fontFamily: 'var(--font-display)',
            }}>
              Dashboard →
            </Link>
          ) : (
            <>
              <Link href={`/${locale}/login`} className="text-sm font-medium transition-colors hover:opacity-80" style={{ color: 'var(--text-secondary)' }}>
                {t('login')}
              </Link>
              <Link href={`/${locale}/register`} className="text-sm px-4 py-2 rounded-xl font-medium transition-all hover:opacity-80" style={{
                background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
                color: 'white',
                fontFamily: 'var(--font-display)',
              }}>
                {t('register')}
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Hero */}
      <main className="max-w-7xl mx-auto px-6 pt-16 pb-24">
        <motion.div variants={container} initial="hidden" animate="show" className="text-center max-w-3xl mx-auto mb-20">
          <motion.div variants={item} className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium mb-6" style={{
            background: 'rgba(124,58,237,0.12)', border: '1px solid rgba(124,58,237,0.3)', color: '#a78bfa',
          }}>
            <span className="w-1.5 h-1.5 rounded-full bg-violet-400 animate-pulse" />
            C2PCT Methodology · 3 Phases · {PHASES.length} Card Types
          </motion.div>

          <motion.h1 variants={item} className="text-5xl sm:text-7xl font-black mb-6 leading-none" style={{
            fontFamily: 'var(--font-display)', letterSpacing: '-0.03em', color: 'var(--text-primary)',
          }}>
            {t('title').split(' ').map((word, i) => (
              <span key={i} style={i > 0 ? { background: 'linear-gradient(135deg, #7c3aed, #06b6d4)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' } : {}}>
                {word}{' '}
              </span>
            ))}
          </motion.h1>

          <motion.p variants={item} className="text-lg sm:text-xl leading-relaxed mb-10" style={{ color: 'var(--text-secondary)' }}>
            {t('description')}
          </motion.p>

          <motion.div variants={item} className="flex flex-col sm:flex-row gap-4 justify-center">
            <motion.button
              id="hero-start-btn"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.97 }}
              onClick={handleStart}
              disabled={loading}
              className="px-10 py-4 rounded-2xl font-bold text-white text-base disabled:opacity-60"
              style={{
                background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
                boxShadow: '0 0 40px rgba(124,58,237,0.4), 0 4px 24px rgba(124,58,237,0.3)',
                fontFamily: 'var(--font-display)',
              }}
            >
              {loading ? '…' : t('start')} {!loading && '→'}
            </motion.button>

            {!isAuthenticated && (
              <Link href={`/${locale}/register`}>
                <motion.div
                  whileHover={{ scale: 1.04 }}
                  className="px-10 py-4 rounded-2xl font-semibold text-sm cursor-pointer"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                    fontFamily: 'var(--font-display)',
                  }}
                >
                  {t('register')} ✨
                </motion.div>
              </Link>
            )}
          </motion.div>
        </motion.div>

        {/* Phase cards */}
        <motion.div variants={container} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          {PHASES.map(({ phase, icon, color, glow, border }) => (
            <motion.div
              key={phase}
              variants={cardAnim}
              whileHover={{ y: -6, scale: 1.02 }}
              className="rounded-3xl p-8 cursor-default"
              style={{
                background: `radial-gradient(ellipse at top right, ${glow}, var(--bg-surface) 60%)`,
                border: `1px solid ${border}`,
                boxShadow: `0 8px 32px ${glow}`,
              }}
            >
              <div className="text-4xl mb-4">{icon}</div>
              <div className="text-sm font-semibold mb-2 uppercase tracking-widest" style={{ color, fontFamily: 'var(--font-display)' }}>
                {PHASE_LABELS[phase]}
              </div>
              <div className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {PHASE_DESCRIPTIONS[phase]}
              </div>
            </motion.div>
          ))}
        </motion.div>
      </main>
    </div>
  )
}

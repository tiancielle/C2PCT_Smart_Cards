'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { motion, type Variants } from 'framer-motion'
import { createSession } from '@/lib/api'
import { PHASE_ORDER, PHASE_DECK_INFO, useSessionStore } from '@/store/useSessionStore'
import { useAuthStore } from '@/store/useAuthStore'

const DECK_SEQUENCE = PHASE_ORDER.map((phase) => ({ phase, ...PHASE_DECK_INFO[phase] }))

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
      const session = await createSession(undefined, 'worst_case')
      setSession(session.session_id, 'worst_case')
      router.push(`/${locale}/cards`)
    } catch {
      router.push(`/${locale}/cards`)
    } finally {
      setLoading(false)
    }
  }

  const deckCards = useMemo(
    () =>
      DECK_SEQUENCE.map((deck, index) => ({
        ...deck,
        index,
      })),
    [],
  )

  return (
    <div className="min-h-screen overflow-x-hidden" style={{ background: 'var(--cream)' }}>
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10" style={{ background: 'radial-gradient(ellipse 80% 60% at 50% -10%, rgba(91,124,153,0.18), transparent 60%), radial-gradient(ellipse 50% 40% at 80% 70%, rgba(184,92,74,0.08), transparent 50%), var(--cream)' }} />

      <header className="sticky top-0 z-40 border-b" style={{ background: 'rgba(248,243,233,0.88)', backdropFilter: 'blur(12px)', borderColor: 'var(--line-soft)' }}>
        <div className="mx-auto flex max-w-[1120px] items-center justify-between px-5 py-4 sm:px-7">
          <button onClick={() => router.push(`/${locale}`)} className="flex items-center gap-2 text-left">
            <span className="h-8 w-8 rounded-[9px]" style={{ background: 'linear-gradient(135deg, #5B7C99, #C98A3D 33%, #5C8A62 66%, #B85C4A)', boxShadow: '0 2px 6px rgba(0,0,0,0.12)' }} />
            <span className="text-[20px] font-semibold tracking-[-0.01em]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>C2PCT</span>
          </button>

          <div className="flex items-center gap-4 sm:gap-5">
            <div className="hidden gap-1 rounded-full border p-1 sm:flex" style={{ background: 'var(--paper)', borderColor: 'var(--line)' }}>
              {['en', 'fr', 'es', 'ar'].map((loc) => (
                <Link
                  key={loc}
                  href={`/${loc}`}
                  className="rounded-full px-3 py-1.5 text-[12px] font-semibold tracking-[0.02em] transition-colors"
                  style={{
                    background: locale === loc ? 'var(--ink)' : 'transparent',
                    color: locale === loc ? 'var(--cream)' : 'var(--ink-soft)',
                  }}
                >
                  {loc.toUpperCase()}
                </Link>
              ))}
            </div>

            {isAuthenticated ? (
              <Link href={`/${locale}/dashboard`} className="rounded-full px-5 py-2.5 text-sm font-semibold transition-shadow" style={{ background: 'var(--ink)', color: 'var(--cream)', fontFamily: 'var(--font-display)' }}>
                Dashboard →
              </Link>
            ) : (
              <div className="flex items-center gap-4">
                <Link href={`/${locale}/login`} className="text-sm font-semibold" style={{ color: 'var(--ink-soft)' }}>
                  {t('login')}
                </Link>
                <Link href={`/${locale}/register`} className="rounded-full px-5 py-2.5 text-sm font-semibold" style={{ background: 'var(--ink)', color: 'var(--cream)', fontFamily: 'var(--font-display)' }}>
                  {t('register')}
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="py-16 sm:py-20">
          <div className="mx-auto grid max-w-[1120px] items-center gap-14 px-5 sm:px-7 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
            <motion.div variants={container} initial="hidden" animate="show">
              <motion.div variants={item} className="mb-4 text-[12.5px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ink-soft)' }}>
                {t('eyebrow_hero')}
              </motion.div>
              <motion.h1 variants={item} className="mb-5 text-[clamp(38px,5vw,58px)] leading-[1.04] tracking-[-0.01em]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                {t('hero_title')}
              </motion.h1>
              <motion.p variants={item} className="mb-8 max-w-[46ch] text-[17px] leading-[1.65]" style={{ color: 'var(--text-secondary)' }}>
                {t('hero_sub')}
              </motion.p>
              <motion.div variants={item} className="flex flex-wrap gap-3">
                <motion.button
                  id="hero-start-btn"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={handleStart}
                  disabled={loading}
                  className="rounded-full px-6 py-3.5 text-sm font-semibold transition-shadow disabled:opacity-60"
                  style={{ background: 'var(--ink)', color: 'var(--cream)', fontFamily: 'var(--font-display)' }}
                >
                  {loading ? '…' : t('cta_play')} {!loading && '→'}
                </motion.button>
                {!isAuthenticated && (
                  <Link href={`/${locale}/register`} className="rounded-full border px-6 py-3.5 text-sm font-semibold" style={{ borderColor: 'var(--line)', color: 'var(--ink)' }}>
                    {t('register')}
                  </Link>
                )}
              </motion.div>
            </motion.div>

            <motion.div variants={container} initial="hidden" animate="show" className="relative h-[260px] sm:h-[340px]">
              {deckCards.map((deck, index) => {
                const rotation = -48 + (96 / Math.max(1, deckCards.length - 1)) * index
                return (
                  <motion.button
                    key={deck.phase}
                    variants={cardAnim}
                    whileHover={{ y: -8, scale: 1.02 }}
                    onClick={handleStart}
                    className="absolute left-1/2 top-1/2 h-[184px] w-[132px] rounded-[14px] border bg-[var(--paper)] p-3 text-left shadow-sm"
                    style={{
                      borderColor: 'var(--line)',
                      boxShadow: 'var(--shadow)',
                      transform: `translate(-50%, -100%) rotate(${rotation}deg)`,
                      transformOrigin: '50% 92%',
                      zIndex: index,
                    }}
                  >
                    <div className="mb-3 h-[5px] w-[26px] rounded-full" style={{ background: deck.color }} />
                    <div className="text-[30px] font-semibold leading-none" style={{ fontFamily: 'var(--font-display)', color: deck.color }}>
                      {deck.letter}
                    </div>
                    <div className="mt-3 text-[12px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--ink-soft)' }}>
                      {deck.label}
                    </div>
                    <div className="mt-2 text-[12.5px] leading-[1.5]" style={{ color: 'var(--ink-soft)' }}>
                      {deck.desc}
                    </div>
                  </motion.button>
                )
              })}
            </motion.div>
          </div>
        </section>

        <section className="py-16">
          <div className="mx-auto max-w-[1120px] px-5 sm:px-7">
            <div className="mb-10 max-w-[60ch]">
              <div className="mb-3 text-[12.5px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ink-soft)' }}>
                {t('eyebrow_decks')}
              </div>
              <h2 className="text-[clamp(26px,3.4vw,36px)] leading-[1.12]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                {t('decks_title')}
              </h2>
              <p className="mt-3 text-[15.5px] leading-[1.6]" style={{ color: 'var(--text-secondary)' }}>
                {t('decks_sub')}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {deckCards.map((deck, index) => (
                <motion.button
                  key={deck.phase}
                  variants={cardAnim}
                  initial="hidden"
                  whileInView="show"
                  viewport={{ once: true, amount: 0.3 }}
                  whileHover={{ y: -3 }}
                  onClick={handleStart}
                  className="flex min-h-[150px] flex-col gap-2 rounded-[20px] border bg-[var(--paper)] p-5 text-left transition-shadow hover:shadow-lg"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold tracking-[0.04em]" style={{ color: 'var(--ink-soft)' }}>
                      0{index + 1}
                    </span>
                    <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px] text-[16px] font-semibold text-white" style={{ background: deck.color, fontFamily: 'var(--font-display)' }}>
                      {deck.letter}
                    </span>
                  </div>
                  <h3 className="text-[17.5px] leading-snug" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                    {deck.label}
                  </h3>
                  <p className="text-[13.5px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
                    {deck.desc}
                  </p>
                </motion.button>
              ))}
            </div>
          </div>
        </section>

        <section className="py-16">
          <div className="mx-auto max-w-[1120px] px-5 sm:px-7">
            <div className="mb-10 max-w-[60ch]">
              <div className="mb-3 text-[12.5px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ink-soft)' }}>
                {t('eyebrow_how')}
              </div>
              <h2 className="text-[clamp(26px,3.4vw,36px)] leading-[1.12]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                {t('how_title')}
              </h2>
            </div>

            <div className="grid gap-6 md:grid-cols-3">
              {[
                { num: '01', title: t('step1_h'), body: t('step1_p') },
                { num: '02', title: t('step2_h'), body: t('step2_p') },
                { num: '03', title: t('step3_h'), body: t('step3_p') },
              ].map((step) => (
                <div key={step.num} className="border-t pt-4" style={{ borderColor: 'var(--ink)' }}>
                  <div className="text-[26px]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-secondary)' }}>
                    {step.num}
                  </div>
                  <h3 className="mt-2 text-[17px]" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[14.5px] leading-[1.6]" style={{ color: 'var(--text-secondary)' }}>
                    {step.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t py-7 pb-10" style={{ borderColor: 'var(--line-soft)' }}>
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-3 px-5 sm:px-7">
          <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            {t('footer_text')}
          </p>
          <p className="text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            C2PCT
          </p>
        </div>
      </footer>
    </div>
  )
}

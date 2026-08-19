'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { motion, AnimatePresence } from 'framer-motion'
import { authRegister, authMe } from '@/lib/api-auth'
import { useAuthStore } from '@/store/useAuthStore'
import { Sparkles } from 'lucide-react'

const EXPERIENCE_LEVELS = ['none', 'beginner', 'intermediate', 'advanced', 'expert'] as const
const EDUCATION_LEVELS = ['high_school', 'bachelor', 'master', 'phd', 'other'] as const
const FOS_LEVELS = ['students', 'teachers', 'researchers', 'instructional designers', 'organisations', 'decision makers'] as const
const LANGUAGES = ['fr', 'en', 'es', 'ar'] as const

export default function RegisterPage() {
  const t = useTranslations('auth')
  const locale = useLocale()
  const router = useRouter()
  const { setAuth } = useAuthStore()

  const [step, setStep] = useState<1 | 2>(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Step 1 — credentials
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  // Step 2 — profile
  const [discipline, setDiscipline] = useState('')
  const [niveauEtude, setNiveauEtude] = useState('')
  const [experienceIa, setExperienceIa] = useState('')
  const [experienceRecherche, setExperienceRecherche] = useState('')
  const [pays, setPays] = useState('')
  const [langue, setLangue] = useState(locale as string)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (step === 1) { setStep(2); return }

    setLoading(true)
    setError(null)

    try {
      const tokenData = await authRegister({
        email,
        password,
        discipline: discipline || undefined,
        niveau_etude: niveauEtude || undefined,
        experience_ia: experienceIa || undefined,
        experience_recherche: experienceRecherche || undefined,
        pays: pays.toUpperCase() || undefined,
        langue: langue || undefined,
      })
      const user = await authMe(tokenData.access_token)
      setAuth(tokenData.access_token, user)
      router.push(`/${locale}/dashboard`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : ''
      setError(msg === 'email_exists' ? t('error_exists') : t('error_generic'))
      setStep(1)
    } finally {
      setLoading(false)
    }
  }

  const inputClass = "w-full px-4 py-3 rounded-2xl text-sm focus:outline-none transition-all"
  const inputStyle = {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border-subtle)',
    color: 'var(--text-primary)',
  }
  const focusHandlers = {
    onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
      e.target.style.borderColor = '#7c3aed'
      e.target.style.boxShadow = '0 0 0 3px rgba(124,58,237,0.15)'
    },
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
      e.target.style.borderColor = 'var(--border-subtle)'
      e.target.style.boxShadow = 'none'
    },
  }

  return (
    <main
      className="min-h-screen flex flex-col items-center justify-center px-4 py-12"
      style={{ background: 'var(--bg-base)' }}
    >
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 60% 50% at 50% 40%, rgba(124,58,237,0.12), transparent 60%), var(--bg-base)',
        }}
      />

      <motion.div
        className="w-full max-w-lg"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        {/* Header */}
        <div className="text-center mb-8">
          <Sparkles size={48} className="mx-auto text-purple-600 mb-2" />
          <h1
            className="text-3xl font-extrabold mt-3"
            style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', color: 'var(--text-primary)' }}
          >
            {t('register_title')}
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            {t('register_subtitle')}
          </p>
        </div>

        {/* Step indicator */}
        <div className="flex items-center gap-3 mb-6 px-2">
          {[1, 2].map((s) => (
            <div key={s} className="flex items-center gap-3 flex-1">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-all flex-shrink-0"
                style={{
                  borderColor: step >= s ? '#7c3aed' : 'var(--border-subtle)',
                  background: step > s ? '#7c3aed' : step === s ? 'rgba(124,58,237,0.15)' : 'transparent',
                  color: step >= s ? (step > s ? 'white' : '#a78bfa') : 'var(--text-muted)',
                }}
              >
                {step > s ? '✓' : s}
              </div>
              <span className="text-xs" style={{ color: step >= s ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                {s === 1 ? 'Account' : 'Profile'}
              </span>
              {s < 2 && <div className="flex-1 h-px" style={{ background: step > s ? '#7c3aed' : 'var(--border-subtle)' }} />}
            </div>
          ))}
        </div>

        {/* Form card */}
        <div
          className="rounded-3xl p-8"
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            boxShadow: '0 20px 60px rgba(0,0,0,0.4)',
          }}
        >
          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            <AnimatePresence mode="wait">
              {step === 1 ? (
                <motion.div
                  key="step1"
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  className="flex flex-col gap-5"
                >
                  <div>
                    <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {t('email')}
                    </label>
                    <input
                      id="register-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={inputClass}
                      style={inputStyle}
                      {...focusHandlers}
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {t('password')}
                      <span className="ml-1 text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                        ({t('password_min')})
                      </span>
                    </label>
                    <input
                      id="register-password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={inputClass}
                      style={inputStyle}
                      {...focusHandlers}
                    />
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="step2"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="flex flex-col gap-4"
                >
                  {/* Field of Study */}
                  <div>
                    <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {t('discipline')}
                    </label>
                    <select
                      id="register-discipline"
                      value={discipline}
                      onChange={(e) => setDiscipline(e.target.value)}
                      className={inputClass}
                      style={inputStyle}
                      {...focusHandlers}
                    >
                      <option value="">—</option>
                      {FOS_LEVELS.map((l) => (
                        <option key={l} value={l}>{t(`fos.${l}`)}</option>
                      ))}
                    </select>
                  </div>

                  {/* Education level */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('niveau_etude')}
                      </label>
                      <select
                        id="register-niveau"
                        value={niveauEtude}
                        onChange={(e) => setNiveauEtude(e.target.value)}
                        className={inputClass}
                        style={inputStyle}
                        {...focusHandlers}
                      >
                        <option value="">—</option>
                        {EDUCATION_LEVELS.map((l) => (
                          <option key={l} value={l}>{t(`education.${l}`)}</option>
                        ))}
                      </select>
                    </div>

                    {/* Language */}
                    <div>
                      <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('langue')}
                      </label>
                      <select
                        id="register-langue"
                        value={langue}
                        onChange={(e) => setLangue(e.target.value)}
                        className={inputClass}
                        style={inputStyle}
                        {...focusHandlers}
                      >
                        {LANGUAGES.map((l) => (
                          <option key={l} value={l}>{t(`languages.${l}`)}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* AI Experience */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('experience_ia')}
                      </label>
                      <select
                        id="register-exp-ia"
                        value={experienceIa}
                        onChange={(e) => setExperienceIa(e.target.value)}
                        className={inputClass}
                        style={inputStyle}
                        {...focusHandlers}
                      >
                        <option value="">—</option>
                        {EXPERIENCE_LEVELS.map((l) => (
                          <option key={l} value={l}>{t(`levels.${l}`)}</option>
                        ))}
                      </select>
                    </div>

                    {/* Research Experience */}
                    <div>
                      <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('experience_recherche')}
                      </label>
                      <select
                        id="register-exp-recherche"
                        value={experienceRecherche}
                        onChange={(e) => setExperienceRecherche(e.target.value)}
                        className={inputClass}
                        style={inputStyle}
                        {...focusHandlers}
                      >
                        <option value="">—</option>
                        {EXPERIENCE_LEVELS.map((l) => (
                          <option key={l} value={l}>{t(`levels.${l}`)}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Country */}
                  <div>
                    <label className="block text-sm font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {t('pays')}
                    </label>
                    <input
                      id="register-pays"
                      type="text"
                      maxLength={2}
                      placeholder={t('pays_placeholder')}
                      value={pays}
                      onChange={(e) => setPays(e.target.value.toUpperCase())}
                      className={inputClass}
                      style={{ ...inputStyle, textTransform: 'uppercase', letterSpacing: '0.1em' }}
                      {...focusHandlers}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Error */}
            {error && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-sm text-center px-3 py-2 rounded-xl"
                style={{ color: '#f87171', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)' }}
              >
                {error}
              </motion.p>
            )}

            {/* Actions */}
            <div className="flex gap-3 mt-1">
              {step === 2 && (
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => setStep(1)}
                  className="flex-1 py-3.5 rounded-2xl font-semibold text-sm transition-all"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-muted)',
                    color: 'var(--text-secondary)',
                    fontFamily: 'var(--font-display)',
                  }}
                >
                  ← Back
                </motion.button>
              )}

              <motion.button
                id="register-submit"
                type="submit"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                disabled={loading}
                className="flex-1 py-3.5 rounded-2xl font-semibold text-white text-sm disabled:opacity-60"
                style={{
                  background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
                  boxShadow: '0 4px 20px rgba(124,58,237,0.4)',
                  fontFamily: 'var(--font-display)',
                }}
              >
                {loading ? '…' : step === 1 ? 'Next →' : t('register_btn')}
              </motion.button>
            </div>
          </form>

          <p className="text-center text-sm mt-6" style={{ color: 'var(--text-muted)' }}>
            {t('have_account')}{' '}
            <Link
              href={`/${locale}/login`}
              className="font-semibold hover:underline"
              style={{ color: '#a78bfa' }}
            >
              {t('login_btn')}
            </Link>
          </p>
        </div>
      </motion.div>
    </main>
  )
}

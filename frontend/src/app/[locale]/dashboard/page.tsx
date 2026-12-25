'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { motion } from 'framer-motion'
import { useAuthStore } from '@/store/useAuthStore'
import { useSessionStore } from '@/store/useSessionStore'
import { createSession, fetchWorkshops, fetchPendingInvitations, acceptInvitation, rejectInvitation, createWorkshop, fetchMyTeachers, respondToTeacher, type TeacherLink } from '@/lib/api'
import type { PendingInvitation, Workshop } from '@/types'
import { Sparkles, ThumbsUp, Brain, Users, FolderOpen } from 'lucide-react'
import { useHydrated } from '@/lib/useHydrated'

export default function DashboardPage() {
  const t = useTranslations('dashboard')
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated, logout } = useAuthStore()
  const { userInteractions, reset, setSession } = useSessionStore()

  const [workshops, setWorkshops] = useState<Workshop[]>([])
  const [invitations, setInvitations] = useState<PendingInvitation[]>([])
  const [teachers, setTeachers] = useState<TeacherLink[]>([])
  const [isCreating, setIsCreating] = useState(false)
  const [newWorkshopName, setNewWorkshopName] = useState('')
  const isHydrated = useHydrated()

  useEffect(() => {
    if (isHydrated && (!isAuthenticated || !user)) {
      router.replace(`/${locale}/login`)
    }
  }, [isHydrated, isAuthenticated, user, locale, router])

  useEffect(() => {
    if (isHydrated && isAuthenticated && token) {
      loadWorkshops()
    }
  }, [isHydrated, isAuthenticated, token])

  // Poll so new invitations show up without refreshing
  useEffect(() => {
    if (!isHydrated || !token) return
    const id = setInterval(() => { if (!document.hidden) loadWorkshops() }, 15000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHydrated, token])

  async function loadWorkshops() {
    if (!token) return
    try {
      const ws = await fetchWorkshops(token)
      setWorkshops(ws)
    } catch (err) {
      if ((err as { status?: number } | null)?.status === 401 || String(err).includes('401')) {
        logout()
        router.replace(`/${locale}/login`)
        return
      }
      console.error('Failed to load workshops:', err)
    }
    try {
      const invs = await fetchPendingInvitations(token)
      setInvitations(invs)
    } catch (err) {
      console.error('Failed to load invitations:', err)
    }
    try {
      setTeachers(await fetchMyTeachers(token))
    } catch (err) {
      console.error('Failed to load teachers:', err)
    }
  }

  async function handleCreateWorkshop(e: React.FormEvent) {
    e.preventDefault()
    if (!newWorkshopName.trim() || !token) return
    try {
      await createWorkshop(token, newWorkshopName)
      setNewWorkshopName('')
      setIsCreating(false)
      loadWorkshops()
    } catch (err) {
      console.error(err)
    }
  }

  async function handleInvite(id: string, accept: boolean) {
    if (!token) return
    try {
      await (accept ? acceptInvitation(token, id) : rejectInvitation(token, id))
      loadWorkshops()
    } catch (err) {
      console.error(err)
    }
  }

  async function handleTeacher(link: TeacherLink, action: 'accept' | 'reject' | 'leave') {
    if (!token) return
    if (action === 'leave' && !confirm(t('confirm_leave_teacher', { email: link.teacher_email }))) return
    try {
      await respondToTeacher(token, link.teacher_id, action)
      loadWorkshops()
    } catch (err) {
      console.error(err)
    }
  }

  if (!isHydrated || !isAuthenticated || !user) return null

  const completedCount = userInteractions.length
  const likedCount = userInteractions.filter((i) => i.rating === 'like').length

  async function handleStartSession() {
    reset()
    try {
      const session = await createSession(undefined, undefined, token)
      setSession(session.session_id)
      router.push(`/${locale}/cards`)
    } catch {
      router.push(`/${locale}/cards`)
    }
  }

  function handleLogout() {
    logout()
    reset()
    router.push(`/${locale}`)
  }

  const stats = [
    { label: t('cards_reviewed'), value: completedCount, icon: <Sparkles size={24} /> },
    { label: t('liked'), value: likedCount, icon: <ThumbsUp size={24} /> },
  ]

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg-base)' }}>
      {/* Background */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background: 'radial-gradient(ellipse 70% 50% at 50% 0%, rgba(124,58,237,0.1), transparent 60%), var(--bg-base)',
        }}
      />

      {/* Header */}
      <header
        className="flex items-center justify-between px-6 py-5 border-b"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      >
        <div className="flex items-center gap-3">
          <Sparkles size={28} className="text-purple-600" />
          <span className="font-bold text-lg" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
            C2PCT
          </span>
        </div>

        <div className="flex items-center gap-4">
          {/* Locale switcher */}
          <div className="hidden sm:flex items-center gap-1">
            {['en', 'fr', 'es', 'ar'].map((loc) => (
              <Link
                key={loc}
                href={`/${loc}/dashboard`}
                className="text-xs px-2 py-1 rounded-lg transition-all"
                style={{
                  background: locale === loc ? 'rgba(124,58,237,0.2)' : 'transparent',
                  color: locale === loc ? '#a78bfa' : 'var(--text-muted)',
                  border: locale === loc ? '1px solid rgba(124,58,237,0.4)' : '1px solid transparent',
                }}
              >
                {loc.toUpperCase()}
              </Link>
            ))}
          </div>

          <div className="text-sm text-right hidden sm:block">
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{user.email}</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{user.role}</p>
          </div>

          {(user.role === 'admin' || user.role === 'teacher') && (
            <button
              onClick={() => router.push(`/${locale}/admin`)}
              className="text-sm px-4 py-2 rounded-xl transition-all shadow-md font-semibold text-white"
              style={{ background: user.role === 'teacher' ? 'linear-gradient(135deg, #059669, #047857)' : 'linear-gradient(135deg, #10b981, #059669)' }}
            >
              {user.role === 'teacher' ? 'My Dashboard' : t('admin_dashboard')}
            </button>
          )}

          <button
            onClick={handleLogout}
            className="text-sm px-4 py-2 rounded-xl transition-all hover:opacity-80"
            style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
          >
            {t('logout')}
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10">
        {/* Welcome */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="mb-10"
        >
          <h1
            className="text-3xl sm:text-4xl font-extrabold mb-2"
            style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', color: 'var(--text-primary)' }}
          >
            {t('welcome', { name: user.email.split('@')[0] })}
          </h1>
          <p className="text-base" style={{ color: 'var(--text-secondary)' }}>
            {user.discipline && `${user.discipline} · `}{user.pays ?? ''}
          </p>
        </motion.div>

        {/* Stats */}
        {completedCount > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-10"
          >
            {stats.map(({ label, value, icon }) => (
              <div
                key={label}
                className="rounded-2xl p-5"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
              >
                <div className="text-2xl mb-1">{icon}</div>
                <div className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                  {value}
                </div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{label}</div>
              </div>
            ))}
          </motion.div>
        )}

        {/* Session mode selection */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="mb-10"
        >
          <h2 className="text-xl font-bold mb-2" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
            {t('sessions_title')}
          </h2>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>{t('sessions_subtitle')}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">

            {/* Individual Mode */}
            <motion.div
              whileHover={{ scale: 1.015, y: -2 }}
              className="rounded-3xl p-7 cursor-pointer flex flex-col justify-between"
              style={{
                background: 'radial-gradient(ellipse at top left, rgba(124,58,237,0.12), var(--bg-surface) 60%)',
                border: '1px solid rgba(124,58,237,0.25)',
              }}
              onClick={handleStartSession}
            >
              <div>
                <div className="mb-4 text-purple-600"><Brain size={40} strokeWidth={1.5} /></div>
                <h3 className="text-lg font-bold mb-2" style={{ color: 'var(--text-primary)' }}>
                  {t('mode_individual_title')}
                </h3>
                <p className="text-sm leading-relaxed mb-6" style={{ color: 'var(--text-secondary)' }}>
                  {t('mode_individual_desc')}
                </p>
                <ul className="space-y-1.5">
                  {[t('ind_step1'), t('ind_step2'), t('ind_step3'), t('ind_step4')].map((step, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span className="mt-0.5" style={{ color: '#7c3aed' }}>▸</span> {step}
                    </li>
                  ))}
                </ul>
              </div>
              <button
                id="start-individual-btn"
                onClick={handleStartSession}
                className="mt-6 w-full py-3 rounded-2xl font-semibold text-white text-sm"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', boxShadow: '0 4px 20px rgba(124,58,237,0.35)' }}
              >
                {t('start_individual')} →
              </button>
            </motion.div>

            {/* Group Mode / Workshops */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="rounded-3xl p-7 flex flex-col"
              style={{
                background: 'radial-gradient(ellipse at top left, rgba(6,182,212,0.1), var(--bg-surface) 60%)',
                border: '1px solid rgba(6,182,212,0.25)',
              }}
            >
              <div className="flex justify-between items-start mb-6">
                <div>
                  <div className="mb-4 text-cyan-600"><Users size={40} strokeWidth={1.5} /></div>
                  <h3 className="text-lg font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                    {t('mode_group_title')}
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('group_subtitle')}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => router.push(`/${locale}/admin/workshops`)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-all"
                    style={{ background: 'linear-gradient(135deg, #6b7280, #4b5563)' }}
                  >
                    {t('manage')}
                  </button>
                  <button
                    onClick={() => setIsCreating(!isCreating)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-all"
                    style={{ background: 'linear-gradient(135deg, #0891b2, #0e7490)' }}
                  >
                    {isCreating ? t('cancel') : t('new_workshop')}
                  </button>
                </div>
              </div>

              {isCreating && (
                <form onSubmit={handleCreateWorkshop} className="mb-6 flex gap-2">
                  <input
                    type="text"
                    value={newWorkshopName}
                    onChange={(e) => setNewWorkshopName(e.target.value)}
                    placeholder={t('workshop_name_placeholder')}
                    className="flex-1 px-3 py-2 text-sm rounded-lg outline-none"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
                    autoFocus
                  />
                  <button type="submit" className="px-3 py-2 text-sm rounded-lg text-white font-semibold" style={{ background: '#0891b2' }}>
                    {t('create')}
                  </button>
                </form>
              )}

              {/* Teachers: pending invites + accepted links */}
              {teachers.length > 0 && (
                <div className="mb-6 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{t('my_teachers')}</h4>
                  {teachers.map(link => (
                    <div key={link.teacher_id} className="flex items-center justify-between gap-2 p-3 rounded-xl text-sm" style={{ background: 'var(--bg-elevated)', border: `1px ${link.status === 'pending' ? 'dashed' : 'solid'} var(--border-subtle)` }}>
                      <div className="min-w-0">
                        <div className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{link.teacher_email}</div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {link.status === 'pending' ? t('teacher_invite_hint') : t('teacher_linked_hint')}
                        </div>
                      </div>
                      {link.status === 'pending' ? (
                        <div className="flex gap-2 shrink-0">
                          <button onClick={() => handleTeacher(link, 'reject')} className="px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}>
                            {t('decline')}
                          </button>
                          <button onClick={() => handleTeacher(link, 'accept')} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white" style={{ background: '#10b981' }}>
                            {t('accept')}
                          </button>
                        </div>
                      ) : (
                        <button onClick={() => handleTeacher(link, 'leave')} className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold text-red-500 hover:bg-red-500/10">
                          {t('leave')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Pending Invitations */}
              {invitations.length > 0 && (
                <div className="mb-6 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{t('pending_invitations')}</h4>
                  {invitations.map(inv => (
                    <div key={inv.id} className="flex items-center justify-between p-3 rounded-xl text-sm" style={{ background: 'var(--bg-elevated)', border: '1px dashed var(--border-subtle)' }}>
                      <div>
                        <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>{inv.workshop_name}</div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('from_admin', { email: inv.admin_email })}</div>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={() => handleInvite(inv.id, false)} className="px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}>
                          {t('decline')}
                        </button>
                        <button onClick={() => handleInvite(inv.id, true)} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white" style={{ background: '#10b981' }}>
                          {t('accept')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* My Workshops */}
              <div className="flex-1 flex flex-col min-h-[150px]">
                <h4 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: 'var(--text-muted)' }}>{t('my_workshops')}</h4>
                {workshops.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-6 border-2 border-dashed rounded-2xl" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="mb-2 opacity-50"><FolderOpen size={28} /></div>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {t('no_workshops_title')}<br/>{t('no_workshops_sub')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 overflow-y-auto pr-1" style={{ maxHeight: '200px' }}>
                    {workshops.map(ws => (
                      <div
                        key={ws.id}
                        onClick={() => router.push(`/${locale}/workshop/${ws.id}`)}
                        className="p-4 rounded-xl cursor-pointer transition-all hover:scale-[1.02]"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                      >
                        <div className="font-semibold text-sm mb-1" style={{ color: 'var(--text-primary)' }}>{ws.nom}</div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {t('members_count', { count: ws.participants.length })} • {user.id === ws.admin_id ? t('role_admin') : t('role_participant')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>

          </div>
        </motion.div>
      </main>
    </div>
  )
}
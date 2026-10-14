'use client'

import { useEffect, useState, use } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { motion } from 'framer-motion'
import { useAuthStore } from '@/store/useAuthStore'
import { fetchWorkshopDetails, inviteToWorkshop, startWorkshopSession, fetchActiveWorkshopSessions } from '@/lib/api'

export default function WorkshopHubPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { id: workshopId } = use(params)
  const locale = useLocale()
  const t = useTranslations('workshop')
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()
  
  const [workshop, setWorkshop] = useState<Record<string, unknown> | null>(null)
  const [activeSessions, setActiveSessions] = useState<Record<string, unknown>[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [students, setStudents] = useState<Array<{ id: string; email: string; status: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isHydrated, setIsHydrated] = useState(false)

  useEffect(() => {
    setIsHydrated(true)
  }, [])

  useEffect(() => {
    if (isHydrated && !isAuthenticated) {
      router.replace(`/${locale}/login`)
      return
    }
    if (isHydrated && token) {
      loadData()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHydrated, isAuthenticated, token, workshopId])

  // Poll so members see new sessions/participants without refreshing
  useEffect(() => {
    if (!token) return
    const id = setInterval(() => { if (!document.hidden) loadData(true) }, 10000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, workshopId])

  async function loadData(silent = false) {
    try {
      if (!silent) setLoading(true)
      const data = await fetchWorkshopDetails(token!, workshopId)
      setWorkshop(data)
      const sessions = await fetchActiveWorkshopSessions(token!, workshopId)
      setActiveSessions(sessions)
      setError(null)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  // Teachers see their roster, admins see all participants (backend scopes it)
  const canInviteStudents = user?.role === 'teacher' || user?.role === 'admin'
  useEffect(() => {
    if (!token || !canInviteStudents) return
    fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'}/api/teacher/students`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(res => (res.ok ? res.json() : []))
      .then(setStudents)
      .catch(() => setStudents([]))
  }, [token, canInviteStudents])

  async function invite(email: string) {
    if (!token) return
    try {
      await inviteToWorkshop(token, workshopId, email)
      setInviteEmail('')
      loadData()
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err))
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    if (inviteEmail) invite(inviteEmail)
  }

  async function handleStartSession() {
    if (!token) return
    try {
      const { session_id } = await startWorkshopSession(token, workshopId)
      router.push(`/${locale}/group?sessionId=${session_id}&workshopId=${workshopId}`)
    } catch {
      alert(t('failed_start_session'))
    }
  }

  if (!isHydrated || loading) return <div className="min-h-screen flex items-center justify-center">{t('loading')}</div>
  if (error || !workshop) return <div className="min-h-screen flex items-center justify-center text-red-500">{error || t('not_found')}</div>

  const isAdmin = user?.id === workshop.admin_id
  const taken = new Set([
    ...(workshop.participants as Array<{ email: string }>).map(p => p.email),
    ...((workshop.invitations as Array<{ email: string; status: string }> | undefined) ?? [])
      .filter(i => i.status === 'pending').map(i => i.email),
  ])
  const invitableStudents = students.filter(s => s.status === 'accepted' && !taken.has(s.email))

  return (
    <div className="min-h-screen p-6 max-w-5xl mx-auto" style={{ background: 'var(--bg-base)' }}>
      <button
        onClick={() => router.push(`/${locale}/dashboard`)}
        className="text-sm flex items-center gap-1.5 mb-8 transition-opacity hover:opacity-70"
        style={{ color: 'var(--text-muted)' }}
      >
        ← {t('back_to_dashboard')}
      </button>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-10">
        <h1 className="text-4xl font-extrabold mb-2" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
          {String(workshop.nom)}
        </h1>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {t('created_on', { date: new Date(workshop.created_at as string).toLocaleDateString(locale) })}
        </p>
      </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        
        {/* Left Column: Sessions */}
        <div className="md:col-span-2 space-y-6">
          <div className="p-6 rounded-3xl" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <h2 className="text-xl font-bold mb-4" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
              {t('live_sessions_title')}
            </h2>
            
            {activeSessions.length > 0 ? (
              <div className="space-y-3 mb-6">
                {activeSessions.map(s => (
                  <div key={String(s.id)} className="flex items-center justify-between p-4 rounded-xl" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
                    <div>
                      <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{t('active_session')}</div>
                      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {t('started_at', { time: new Date(s.created_at as string).toLocaleTimeString(locale) })}
                      </div>
                    </div>
                    <button 
                      onClick={() => router.push(`/${locale}/group?sessionId=${s.id}&workshopId=${workshopId}`)}
                      className="px-4 py-2 rounded-xl text-sm font-semibold text-white"
                      style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}
                    >
                      {t('join_live')}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>{t('no_active_sessions')}</p>
            )}

            {isAdmin && <button
              onClick={handleStartSession}
              className="w-full py-4 rounded-2xl font-semibold text-white transition-all hover:opacity-90"
              style={{ background: 'linear-gradient(135deg, #0891b2, #0e7490)' }}
            >
              {t('start_new_session')} →
            </button>}
          </div>
        </div>

        {/* Right Column: Team Members */}
        <div className="space-y-6">
          <div className="p-6 rounded-3xl" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <h2 className="text-xl font-bold mb-4" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
              {t('team_members')}
            </h2>
            
            <div className="space-y-3 mb-6">
              {(workshop.participants as Array<{ user_id: string; email: string; role: string }>).map((p: { user_id: string; email: string; role: string }) => (
                <div key={String(p.user_id)} className="flex justify-between items-center py-2.5 px-3 rounded-xl" style={{ background: 'var(--bg-elevated)' }}>
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{p.email}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: p.role === 'admin' ? 'rgba(124,58,237,0.15)' : 'rgba(156,163,175,0.15)', color: p.role === 'admin' ? '#7c3aed' : 'var(--text-muted)' }}>
                    {p.role}
                  </span>
                </div>
              ))}
            </div>

            {isAdmin && (
              <form onSubmit={handleInvite} className="mt-6 pt-6 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <h3 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: 'var(--text-muted)' }}>
                  {t('invite_new_member')}
                </h3>
                <div className="flex flex-col gap-3">
                  <input 
                    type="email" 
                    value={inviteEmail} 
                    onChange={e => setInviteEmail(e.target.value)} 
                    placeholder={t('email_placeholder')} 
                    className="w-full px-4 py-2.5 text-sm rounded-xl outline-none"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
                    required
                  />
                  <button type="submit" className="w-full py-2.5 text-sm rounded-xl text-white font-semibold transition-all hover:opacity-90" style={{ background: '#7c3aed' }}>
                    {t('send_invitation')}
                  </button>
                </div>
              </form>
            )}

            {isAdmin && canInviteStudents && students.some(s => s.status === 'accepted') && (
              <div className="mt-6">
                <h3 className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                  {t('my_students')}
                </h3>
                {invitableStudents.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('no_students_to_invite')}</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {invitableStudents.map(s => (
                      <div key={s.id} className="flex justify-between items-center gap-2 py-2 px-3 rounded-xl" style={{ background: 'var(--bg-elevated)' }}>
                        <span className="text-sm truncate" style={{ color: 'var(--text-primary)' }}>{s.email}</span>
                        <button onClick={() => invite(s.email)} className="shrink-0 px-3 py-1 text-xs rounded-lg text-white font-semibold hover:opacity-90" style={{ background: '#7c3aed' }}>
                          {t('invite')}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {isAdmin && Array.isArray(workshop.invitations) && workshop.invitations.length > 0 && (
              <div className="mt-6">
                <h3 className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                  {t('pending_invites')}
                </h3>
                {(workshop.invitations as Array<{ id: string; email: string; status: string }>).map((inv: { id: string; email: string; status: string }) => (
                  <div key={String(inv.id)} className="text-xs py-1" style={{ color: 'var(--text-secondary)' }}>
                    {inv.email} <span className="opacity-50">({inv.status})</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  )
}
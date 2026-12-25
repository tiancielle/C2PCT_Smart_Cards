'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { motion, AnimatePresence } from 'framer-motion'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts'
import { useAuthStore } from '@/store/useAuthStore'
import { UserPlus, Trash2, Users, BarChart2, Download, Library } from 'lucide-react'
import { fetchSessionLibrary, type LibrarySession } from '@/lib/api'
import { StatusBadge, formatDate } from '@/components/ResultsBits'
import { errorMessage } from '@/lib/errors'
import { API_URL } from '@/lib/config'
import './export.css'

interface OverviewStats {
  total_sessions: number
  total_participants: number
  avg_session_duration_minutes: number
  sessions_by_mode: Record<string, number>
  participants_by_discipline: Record<string, number>
  participants_by_country: Record<string, number>
  phase_stats: Record<string, { avg_time_seconds: number, avg_rating: number, count: number }>
  confidence_delta: number
  cognitive_insights: Array<{
    event_type: string
    phase: string
    indicator_key: string
    indicator_value: string
    confidence: number
    session_id: string
  }>
}

interface Student {
  id: string
  email: string
  discipline: string | null
  niveau_etude: string | null
  linked_at: string
  status: 'pending' | 'accepted'
}

const COLORS = ['#7c3aed', '#06b6d4', '#10b981', '#f59e0b', '#ec4899']

type Tab = 'dashboard' | 'students' | 'library'

export default function AdminDashboardPage() {
  const t = useTranslations('admin')
  const tv = useTranslations('admin.views')
  const tNav = useTranslations('nav')
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()

  const isAdmin = user?.role === 'admin'
  const isTeacher = user?.role === 'teacher'

  const [stats, setStats] = useState<OverviewStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<Tab>('dashboard')

  // Student management state (teachers only)
  const [students, setStudents] = useState<Student[]>([])
  const [studentsLoading, setStudentsLoading] = useState(true)
  const [newStudentEmail, setNewStudentEmail] = useState('')
  const [addingStudent, setAddingStudent] = useState(false)
  const [studentError, setStudentError] = useState<string | null>(null)

  // Session library (teacher: own workshops, admin: all)
  const [library, setLibrary] = useState<LibrarySession[] | null>(null)
  useEffect(() => {
    if (activeTab !== 'library' || !isAuthenticated) return
    fetchSessionLibrary().then(setLibrary).catch(() => setLibrary([]))
  }, [activeTab, isAuthenticated])

  // Guard: only admin or teacher can access
  useEffect(() => {
    if (!isAuthenticated || (!isAdmin && !isTeacher)) {
      router.replace(`/${locale}/dashboard`)
    }
  }, [isAuthenticated, isAdmin, isTeacher, locale, router])

  // Fetch overview stats from scoped endpoint
  useEffect(() => {
    if (!isAuthenticated || (!isAdmin && !isTeacher)) return

    async function fetchStats() {
      try {
        // Teachers use /api/teacher/stats/overview (auto-scoped by backend)
        // Admins can use the same endpoint (returns all data)
        const endpoint = `${API_URL}/api/teacher/stats/overview`
        const res = await fetch(endpoint, {
          headers: { 'Authorization': `Bearer ${token}` }
        })
        if (!res.ok) throw new Error('Failed to fetch stats')
        setStats(await res.json())
      } catch (err) {
        setError(errorMessage(err))
      } finally {
        setLoading(false)
      }
    }

    fetchStats()
  }, [isAuthenticated, isAdmin, isTeacher, token])

  // Fetch students when tab changes (teachers only).
  // studentsLoading starts true so the first visit shows the spinner; later
  // refreshes keep the current list visible instead of blanking it.
  useEffect(() => {
    if (activeTab !== 'students' || !isAuthenticated) return

    async function fetchStudents() {
      try {
        const res = await fetch(`${API_URL}/api/teacher/students`, {
          headers: { 'Authorization': `Bearer ${token}` }
        })
        if (!res.ok) throw new Error('Failed to fetch students')
        setStudents(await res.json())
      } catch (err) {
        setStudentError(errorMessage(err))
      } finally {
        setStudentsLoading(false)
      }
    }

    fetchStudents()
  }, [activeTab, isAuthenticated, token])

  async function handleAddStudent(e: React.FormEvent) {
    e.preventDefault()
    if (!newStudentEmail.trim()) return
    setAddingStudent(true)
    setStudentError(null)
    try {
      const res = await fetch(`${API_URL}/api/teacher/students`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: newStudentEmail.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to add student')
      setStudents((prev) => [...prev, data])
      setNewStudentEmail('')
    } catch (err) {
      setStudentError(errorMessage(err))
    } finally {
      setAddingStudent(false)
    }
  }

  async function handleRemoveStudent(studentId: string) {
    try {
      const res = await fetch(`${API_URL}/api/teacher/students/${studentId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` },
      })
      if (!res.ok) throw new Error('Failed to remove student')
      setStudents((prev) => prev.filter((s) => s.id !== studentId))
    } catch (err) {
      setStudentError(errorMessage(err))
    }
  }

  const handleExport = async (type: 'csv') => {
    try {
      const res = await fetch(`${API_URL}/api/teacher/export/${type}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (!res.ok) throw new Error('Export failed')
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `c2pct_export.${type}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)
    } catch {
      alert('Failed to export data')
    }
  }

  const handleExportAdmin = async (type: 'csv' | 'excel') => {
    try {
      const res = await fetch(`${API_URL}/api/admin/export/${type}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (!res.ok) throw new Error('Export failed')
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `c2pct_export.${type === 'csv' ? 'csv' : 'xlsx'}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)
    } catch {
      alert('Failed to export data')
    }
  }

  if (loading || !stats) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ background: 'var(--bg-base)' }}>
        <p style={{ color: 'var(--text-secondary)' }}>{t('loading')}</p>
      </div>
    )
  }

  const modeData = Object.entries(stats.sessions_by_mode).map(([name, value]) => ({ name, value }))
  const disciplineData = Object.entries(stats.participants_by_discipline).map(([name, value]) => ({ name, value }))

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <BarChart2 size={16} /> },
    ...(isTeacher ? [{ id: 'students' as Tab, label: 'My Students', icon: <Users size={16} /> }] : []),
    { id: 'library', label: tv('library_tab'), icon: <Library size={16} /> },
  ]

  return (
    <div className="min-h-screen p-6 md:p-12" style={{ background: 'var(--bg-base)' }}>
      {/* Background glow */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background: `radial-gradient(ellipse 60% 50% at 50% 10%, rgba(16, 185, 129, 0.1), transparent 60%), var(--bg-base)`,
        }}
      />

      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
          <div>
            <div className="flex items-center gap-3 mb-4 no-print flex-wrap">
              <button
                onClick={() => router.push(`/${locale}/dashboard`)}
                className="text-sm flex items-center gap-1.5 transition-opacity hover:opacity-70"
                style={{ color: 'var(--text-muted)' }}
              >
                {tNav('back')}
              </button>
              <div className="h-4 w-px bg-[var(--border-subtle)]" />
              {isAdmin && (
                <>
                  <button
                    onClick={() => router.push(`/${locale}/admin/cards`)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold transition-all"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  >
                    {t('manage_cards')}
                  </button>
                  <button
                    onClick={() => router.push(`/${locale}/admin/workshops`)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold transition-all"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  >
                    {t('manage_workshops')}
                  </button>
                  <button
                    onClick={() => router.push(`/${locale}/admin/users`)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold transition-all"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  >
                    {t('manage_users')}
                  </button>
                </>
              )}
              {/* Role badge */}
              <span
                className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider"
                style={{
                  background: isAdmin ? 'rgba(124,58,237,0.15)' : 'rgba(16,185,129,0.15)',
                  color: isAdmin ? '#7c3aed' : '#10b981',
                }}
              >
                {user?.role}
              </span>
            </div>
            <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
              {isTeacher ? 'Teacher Dashboard' : t('title')}
            </h1>
            <p style={{ color: 'var(--text-secondary)' }}>
              {isTeacher ? 'Session data from the workshops you run' : t('subtitle')}
            </p>
          </div>

          <div className="flex gap-3 no-print flex-wrap">
            <button
              onClick={() => handleExport('csv')}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
            >
              <Download size={14} /> CSV
            </button>
            {isAdmin && (
              <>
                <button
                  onClick={() => handleExportAdmin('excel')}
                  className="px-4 py-2 rounded-xl text-sm font-semibold transition-all"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                >
                  {t('export_excel')}
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-white transition-all shadow-lg shadow-emerald-500/20"
                  style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}
                >
                  {t('export_pdf')}
                </button>
              </>
            )}
          </div>
        </header>

        {error && (
          <p className="mb-6 text-sm text-red-500 bg-red-500/10 py-2 px-4 rounded-xl border border-red-500/20 no-print">
            {error}
          </p>
        )}

        {/* Tabs */}
        {(isTeacher || isAdmin) && (
          <div className="flex gap-2 mb-8 no-print">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all"
                style={{
                  background: activeTab === tab.id ? '#10b981' : 'var(--bg-elevated)',
                  color: activeTab === tab.id ? '#fff' : 'var(--text-primary)',
                  border: '1px solid var(--border-subtle)',
                  boxShadow: activeTab === tab.id ? '0 4px 16px rgba(16,185,129,0.3)' : 'none',
                }}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* ── DASHBOARD TAB ── */}
          {activeTab === 'dashboard' && (
            <motion.div
              key="dashboard"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2 }}
            >
              {/* KPI Cards */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-10">
                {[
                  { label: t('total_sessions'), value: stats.total_sessions, color: 'var(--text-primary)' },
                  { label: t('total_participants'), value: stats.total_participants, color: 'var(--text-primary)' },
                  { label: t('avg_time'), value: `${stats.avg_session_duration_minutes} min`, color: '#10b981' },
                  {
                    label: t('confidence_delta'),
                    value: `${stats.confidence_delta > 0 ? '+' : ''}${stats.confidence_delta}`,
                    color: stats.confidence_delta >= 0 ? '#3b82f6' : '#ef4444',
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="p-6 rounded-3xl print-card"
                    style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                  >
                    <p className="text-sm uppercase tracking-wider font-semibold mb-2" style={{ color: 'var(--text-muted)' }}>
                      {kpi.label}
                    </p>
                    <p className="text-4xl font-bold" style={{ color: kpi.color }}>{kpi.value}</p>
                  </div>
                ))}
              </div>

              {/* Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>
                    {t('demographics')} (Discipline)
                  </h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={disciplineData} cx="50%" cy="50%" innerRadius={60} outerRadius={90} paddingAngle={5} dataKey="value">
                          {disciplineData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: 'none', borderRadius: '12px' }} itemStyle={{ color: 'var(--text-primary)' }} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>Session Distribution by Mode</h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={modeData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                        <XAxis dataKey="name" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} />
                        <YAxis stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} />
                        <Tooltip cursor={{ fill: 'rgba(255,255,255,0.05)' }} contentStyle={{ background: 'var(--bg-elevated)', border: 'none', borderRadius: '12px' }} />
                        <Bar dataKey="value" fill="#7c3aed" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Phase Analysis */}
              {stats.phase_stats && Object.keys(stats.phase_stats).length > 0 && (
                <div className="mt-6 p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>{t('phase_analysis')}</h2>
                  <div className="h-80">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={Object.entries(stats.phase_stats).map(([name, data]) => ({ name, ...data }))} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                        <XAxis dataKey="name" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                        <YAxis yAxisId="left" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} label={{ value: t('avg_time_sec'), angle: -90, position: 'insideLeft', style: { fill: 'var(--text-muted)' } }} />
                        <YAxis yAxisId="right" orientation="right" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} label={{ value: t('avg_rating'), angle: 90, position: 'insideRight', style: { fill: 'var(--text-muted)' } }} />
                        <Tooltip cursor={{ fill: 'rgba(255,255,255,0.05)' }} contentStyle={{ background: 'var(--bg-elevated)', border: 'none', borderRadius: '12px' }} />
                        <Legend />
                        <Bar yAxisId="left" dataKey="avg_time_seconds" name={t('avg_time_sec')} fill="#06b6d4" radius={[4, 4, 0, 0]} />
                        <Bar yAxisId="right" dataKey="avg_rating" name={t('avg_rating')} fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Cognitive Insights */}
              {stats.cognitive_insights && stats.cognitive_insights.length > 0 && (
                <div className="mt-6 p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>{t('cognitive_insights')}</h2>
                  <div className="space-y-4">
                    {stats.cognitive_insights.map((insight, idx) => (
                      <div key={idx} className="p-4 rounded-xl flex flex-col md:flex-row gap-4 justify-between items-start md:items-center" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
                        <div>
                          <div className="flex gap-2 items-center mb-1">
                            <span className="px-2 py-1 text-xs font-bold rounded-md" style={{ background: 'rgba(124, 58, 237, 0.1)', color: '#7c3aed' }}>{insight.event_type}</span>
                            <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Phase: {insight.phase || 'N/A'}</span>
                          </div>
                          <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{insight.indicator_key}</p>
                          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>{insight.indicator_value}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs uppercase font-bold" style={{ color: 'var(--text-muted)' }}>{t('confidence_score')}</p>
                          <p className="text-lg font-bold" style={{ color: insight.confidence >= 0.8 ? '#10b981' : '#f59e0b' }}>
                            {Math.round(insight.confidence * 100)}%
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* ── STUDENTS TAB (teacher only) ── */}
          {activeTab === 'students' && isTeacher && (
            <motion.div
              key="students"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2 }}
            >
              <div className="p-6 rounded-3xl mb-6" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <h2 className="text-lg font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>
                  Invite a Student by Email
                </h2>
                <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
                  The student must already have a registered account. They get an invitation on their dashboard; once they accept, you can invite them to your workshops.
                </p>
                <form onSubmit={handleAddStudent} className="flex gap-3">
                  <input
                    type="email"
                    value={newStudentEmail}
                    onChange={(e) => setNewStudentEmail(e.target.value)}
                    placeholder="student@university.edu"
                    className="flex-1 px-4 py-2.5 rounded-xl text-sm border outline-none"
                    style={{
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      borderColor: 'var(--border-subtle)',
                    }}
                    required
                  />
                  <button
                    type="submit"
                    disabled={addingStudent}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white transition-all disabled:opacity-50"
                    style={{ background: 'linear-gradient(135deg, #10b981, #059669)', boxShadow: '0 4px 14px rgba(16,185,129,0.3)' }}
                  >
                    <UserPlus size={16} />
                    {addingStudent ? 'Sending…' : 'Send Invite'}
                  </button>
                </form>
                {studentError && (
                  <p className="mt-3 text-sm text-red-500">{studentError}</p>
                )}
              </div>

              <div className="p-6 rounded-3xl" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Your Students ({students.length})
                  </h2>
                </div>

                {studentsLoading ? (
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
                ) : students.length === 0 ? (
                  <div className="text-center py-12">
                    <Users size={40} className="mx-auto mb-3 opacity-20" style={{ color: 'var(--text-muted)' }} />
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                      No students linked yet. Add a student above to start tracking their progress.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {students.map((student) => (
                      <div
                        key={student.id}
                        className="flex items-center justify-between p-4 rounded-2xl"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                      >
                        <button
                          className="text-left disabled:cursor-default"
                          disabled={student.status !== 'accepted'}
                          onClick={() => router.push(`/${locale}/admin/students/${student.id}`)}
                        >
                          <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
                            {student.email}
                            {student.status === 'pending' && (
                              <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-500/15 text-amber-500">Pending</span>
                            )}
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {[student.discipline, student.niveau_etude].filter(Boolean).join(' · ') || 'No profile info'}
                            {' · '}Added {new Date(student.linked_at).toLocaleDateString()}
                          </p>
                          {student.status === 'accepted' && (
                            <p className="text-xs mt-1 font-semibold text-purple-400">{tv('view_history')} →</p>
                          )}
                        </button>
                        <button
                          onClick={() => handleRemoveStudent(student.id)}
                          className="p-2 rounded-xl transition-colors hover:bg-red-500/10"
                          style={{ color: 'var(--text-muted)' }}
                          title={student.status === 'pending' ? 'Cancel invitation' : 'Remove student'}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
          {/* ── LIBRARY TAB ── */}
          {activeTab === 'library' && (
            <motion.div
              key="library"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2 }}
            >
              <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>{tv('library_intro')}</p>
              {library === null ? (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{tv('loading')}</p>
              ) : library.length === 0 ? (
                <div className="text-center py-12">
                  <Library size={40} className="mx-auto mb-3 opacity-20" style={{ color: 'var(--text-muted)' }} />
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{tv('library_empty')}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {library.map((s) => (
                    <button
                      key={s.session_id}
                      onClick={() => router.push(`/${locale}/admin/sessions/${s.session_id}`)}
                      className="w-full text-left p-5 rounded-2xl transition-colors hover:opacity-90"
                      style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                        <div className="flex items-center gap-3">
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{s.workshop_name}</span>
                          <StatusBadge status={s.status} />
                        </div>
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {formatDate(s.created_at, locale)} · {tv('members_count', { count: s.members })} · {tv('group_answers_count', { count: s.group_answers })}
                        </span>
                      </div>
                      <p className="text-sm line-clamp-2" style={{ color: s.summary ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                        {s.summary ? `📊 ${s.summary.replace(/[#*_`>]/g, '')}` : tv('no_synthesis')}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

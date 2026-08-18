'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { motion } from 'framer-motion'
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

const COLORS = ['#7c3aed', '#06b6d4', '#10b981', '#f59e0b', '#ec4899']

export default function AdminDashboardPage() {
  const t = useTranslations('admin')
  const tNav = useTranslations('nav')
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()

  const [stats, setStats] = useState<OverviewStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'admin') {
      router.replace(`/${locale}/dashboard`)
      return
    }

    async function fetchStats() {
      try {
        const res = await fetch(`${API_URL}/api/admin/stats/overview`, {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        })
        if (!res.ok) throw new Error('Failed to fetch stats')
        const data = await res.json()
        setStats(data)
      } catch (err: any) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchStats()
  }, [isAuthenticated, user, token, locale, router, API_URL])

  const handleExport = async (type: 'csv' | 'excel') => {
    try {
      const res = await fetch(`${API_URL}/api/admin/export/${type}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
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
    } catch (err) {
      console.error(err)
      alert("Failed to export data")
    }
  }

  if (loading || !stats) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ background: 'var(--bg-base)' }}>
        <p style={{ color: 'var(--text-secondary)' }}>{t('loading')}</p>
      </div>
    )
  }

  // Transform data for Recharts
  const modeData = Object.entries(stats.sessions_by_mode).map(([name, value]) => ({ name, value }))
  const disciplineData = Object.entries(stats.participants_by_discipline).map(([name, value]) => ({ name, value }))

  return (
    <div className="min-h-screen p-6 md:p-12" style={{ background: 'var(--bg-base)' }}>
      {/* Background glow */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10 transition-all duration-1000"
        style={{
          background: `radial-gradient(ellipse 60% 50% at 50% 10%, rgba(16, 185, 129, 0.1), transparent 60%), var(--bg-base)`,
        }}
      />

      <div className="max-w-6xl mx-auto">
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center mb-10 gap-4">
          <div>
            <div className="flex items-center gap-4 mb-4 no-print">
              <button
                onClick={() => router.push(`/${locale}/dashboard`)}
                className="text-sm flex items-center gap-1.5 transition-opacity hover:opacity-70"
                style={{ color: 'var(--text-muted)' }}
              >
                {tNav('back')}
              </button>
              <div className="h-4 w-px bg-[var(--border-subtle)]" />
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
            </div>
            <h1 className="text-3xl font-bold mb-2" style={{ color: 'var(--text-primary)' }}>
              {t('title')}
            </h1>
            <p style={{ color: 'var(--text-secondary)' }}>
              {t('subtitle')}
            </p>
          </div>

          <div className="flex gap-3 no-print">
            <button
              onClick={() => handleExport('csv')}
              className="px-4 py-2 rounded-xl text-sm font-semibold transition-all"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
            >
              {t('export_csv')}
            </button>
            <button
              onClick={() => handleExport('excel')}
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
          </div>
        </header>

        {error && (
          <p className="mb-6 text-sm text-red-500 bg-red-500/10 py-2 px-4 rounded-xl border border-red-500/20 no-print">
            {error}
          </p>
        )}

        {/* Top KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
          <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <p className="text-sm uppercase tracking-wider font-semibold mb-2" style={{ color: 'var(--text-muted)' }}>
              {t('total_sessions')}
            </p>
            <p className="text-4xl font-bold" style={{ color: 'var(--text-primary)' }}>{stats.total_sessions}</p>
          </div>
          <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <p className="text-sm uppercase tracking-wider font-semibold mb-2" style={{ color: 'var(--text-muted)' }}>
              {t('total_participants')}
            </p>
            <p className="text-4xl font-bold" style={{ color: 'var(--text-primary)' }}>{stats.total_participants}</p>
          </div>
          <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <p className="text-sm uppercase tracking-wider font-semibold mb-2" style={{ color: 'var(--text-muted)' }}>
              {t('avg_time')}
            </p>
            <p className="text-4xl font-bold" style={{ color: '#10b981' }}>{stats.avg_session_duration_minutes}</p>
          </div>
          <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <p className="text-sm uppercase tracking-wider font-semibold mb-2" style={{ color: 'var(--text-muted)' }}>
              {t('confidence_delta')}
            </p>
            <p className="text-4xl font-bold" style={{ color: stats.confidence_delta >= 0 ? '#3b82f6' : '#ef4444' }}>
              {stats.confidence_delta > 0 ? '+' : ''}{stats.confidence_delta}
            </p>
          </div>
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* Discipline Demographics Pie Chart */}
          <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>
              {t('demographics')} (Discipline)
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={disciplineData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {disciplineData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip 
                    contentStyle={{ background: 'var(--bg-elevated)', border: 'none', borderRadius: '12px' }}
                    itemStyle={{ color: 'var(--text-primary)' }}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Session Mode Bar Chart */}
          <div className="p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>
              Session Distribution by Mode
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={modeData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                  <XAxis dataKey="name" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} />
                  <YAxis stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                    contentStyle={{ background: 'var(--bg-elevated)', border: 'none', borderRadius: '12px' }}
                  />
                  <Bar dataKey="value" fill="#7c3aed" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

        </div>

        {/* Phase 5: Phase Analysis Charts */}
        {stats.phase_stats && Object.keys(stats.phase_stats).length > 0 && (
          <div className="mt-6 p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>
              {t('phase_analysis')}
            </h2>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={Object.entries(stats.phase_stats).map(([name, data]) => ({ name, ...data }))} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                  <XAxis dataKey="name" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                  <YAxis yAxisId="left" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} label={{ value: t('avg_time_sec'), angle: -90, position: 'insideLeft', style: { fill: 'var(--text-muted)' } }} />
                  <YAxis yAxisId="right" orientation="right" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)' }} label={{ value: t('avg_rating'), angle: 90, position: 'insideRight', style: { fill: 'var(--text-muted)' } }} />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                    contentStyle={{ background: 'var(--bg-elevated)', border: 'none', borderRadius: '12px' }}
                  />
                  <Legend />
                  <Bar yAxisId="left" dataKey="avg_time_seconds" name={t('avg_time_sec')} fill="#06b6d4" radius={[4, 4, 0, 0]} />
                  <Bar yAxisId="right" dataKey="avg_rating" name={t('avg_rating')} fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Phase 5: Cognitive Insights Panel */}
        {stats.cognitive_insights && stats.cognitive_insights.length > 0 && (
          <div className="mt-6 p-6 rounded-3xl print-card" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-primary)' }}>
              {t('cognitive_insights')}
            </h2>
            <div className="space-y-4">
              {stats.cognitive_insights.map((insight, idx) => (
                <div key={idx} className="p-4 rounded-xl flex flex-col md:flex-row gap-4 justify-between items-start md:items-center" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
                  <div>
                    <div className="flex gap-2 items-center mb-1">
                      <span className="px-2 py-1 text-xs font-bold rounded-md" style={{ background: 'rgba(124, 58, 237, 0.1)', color: '#7c3aed' }}>
                        {insight.event_type}
                      </span>
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                        Phase: {insight.phase || 'N/A'}
                      </span>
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

      </div>
    </div>
  )
}

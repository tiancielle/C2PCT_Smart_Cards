'use client'

/** A student's answers, session by session (teacher: own workshops; admin: everything). */

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useAuthStore } from '@/store/useAuthStore'
import { fetchStudentHistory, type StudentHistory } from '@/lib/api'
import { AnswerList, EvaluationRow, StatusBadge, formatDate, panel } from '@/components/ResultsBits'

export default function StudentHistoryPage() {
  const t = useTranslations('admin.views')
  const locale = useLocale()
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const { user, isAuthenticated } = useAuthStore()
  const allowed = isAuthenticated && (user?.role === 'teacher' || user?.role === 'admin')

  const [history, setHistory] = useState<StudentHistory | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!allowed) {
      router.replace(`/${locale}/dashboard`)
      return
    }
    fetchStudentHistory(id).then(setHistory).catch(() => setError(true))
  }, [allowed, id, locale, router])

  if (!allowed) return null

  return (
    <main className="min-h-screen p-6 md:p-12" style={{ background: 'var(--bg-base)' }}>
      <div className="max-w-4xl mx-auto">
        <button onClick={() => router.back()} className="text-sm mb-6 hover:opacity-70" style={{ color: 'var(--text-muted)' }}>← {t('back')}</button>

        {error && <p className="text-red-500">{t('not_found')}</p>}
        {!history && !error && <p style={{ color: 'var(--text-muted)' }}>{t('loading')}</p>}

        {history && (
          <>
            <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--text-primary)' }}>{history.student.email}</h1>
            <p className="text-sm mb-8" style={{ color: 'var(--text-muted)' }}>
              {[history.student.discipline, history.student.niveau_etude].filter(Boolean).join(' · ')}
              {' · '}{t('sessions_count', { count: history.sessions.length })}
            </p>

            {history.sessions.length === 0 && <p className="italic" style={{ color: 'var(--text-muted)' }}>{t('history_empty')}</p>}

            <div className="flex flex-col gap-6">
              {history.sessions.map(s => (
                <section key={s.session_id} className="p-6 rounded-3xl" style={panel}>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                        {s.workshop_name ?? t('individual_session')}
                      </h2>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {formatDate(s.created_at, locale)} · {t('answers_count', { count: s.answers.length })}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={s.status} />
                      {s.workshop_id && (
                        <button onClick={() => router.push(`/${locale}/admin/sessions/${s.session_id}`)} className="text-xs font-semibold text-purple-400 hover:underline">
                          {t('open_session')} →
                        </button>
                      )}
                    </div>
                  </div>
                  <EvaluationRow evaluation={s.evaluation} />
                  <AnswerList answers={s.answers} />
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  )
}

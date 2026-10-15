'use client'

/** One group session from the library: saved synthesis, the group's answers, each member's answers. */

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useAuthStore } from '@/store/useAuthStore'
import { fetchSessionDetail, type SessionDetail } from '@/lib/api'
import { AnswerList, EvaluationRow, GroupAnswerList, StatusBadge, SynthesisBox, formatDate, panel } from '@/components/ResultsBits'

export default function SessionDetailPage() {
  const t = useTranslations('admin.views')
  const locale = useLocale()
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const { user, isAuthenticated } = useAuthStore()
  const allowed = isAuthenticated && (user?.role === 'teacher' || user?.role === 'admin')

  const [session, setSession] = useState<SessionDetail | null>(null)
  const [error, setError] = useState(false)
  const [openMember, setOpenMember] = useState<string | null>(null)

  useEffect(() => {
    if (!allowed) {
      router.replace(`/${locale}/dashboard`)
      return
    }
    fetchSessionDetail(id).then(setSession).catch(() => setError(true))
  }, [allowed, id, locale, router])

  if (!allowed) return null

  return (
    <main className="min-h-screen p-6 md:p-12" style={{ background: 'var(--bg-base)' }}>
      <div className="max-w-4xl mx-auto">
        <button onClick={() => router.back()} className="text-sm mb-6 hover:opacity-70" style={{ color: 'var(--text-muted)' }}>← {t('back')}</button>

        {error && <p className="text-red-500">{t('not_found')}</p>}
        {!session && !error && <p style={{ color: 'var(--text-muted)' }}>{t('loading')}</p>}

        {session && (
          <div className="flex flex-col gap-8">
            <header>
              <div className="flex items-center gap-3 mb-1">
                <h1 className="text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>{session.workshop_name}</h1>
                <StatusBadge status={session.status} />
              </div>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                {formatDate(session.created_at, locale)} · {t('members_count', { count: session.members.length })}
              </p>
            </header>

            <SynthesisBox
              sessionId={session.session_id}
              summary={session.summary}
              canGenerate={session.is_host || user?.role === 'admin'}
              onChange={summary => setSession(s => (s ? { ...s, summary } : s))}
            />

            <section>
              <h2 className="text-xl font-bold mb-4" style={{ color: 'var(--text-primary)' }}>{t('group_answers')}</h2>
              <GroupAnswerList answers={session.group_answers} />
            </section>

            <section>
              <h2 className="text-xl font-bold mb-4" style={{ color: 'var(--text-primary)' }}>{t('member_answers')}</h2>
              <div className="flex flex-col gap-3">
                {session.members.map(m => (
                  <div key={m.user_id} className="rounded-3xl" style={panel}>
                    <button
                      onClick={() => setOpenMember(openMember === m.user_id ? null : m.user_id)}
                      className="w-full flex items-center justify-between gap-3 p-5 text-left"
                    >
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{m.email ?? t('deleted_user')}</span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {t('answers_count', { count: m.answers.length })} {openMember === m.user_id ? '▲' : '▼'}
                      </span>
                    </button>
                    {openMember === m.user_id && (
                      <div className="px-5 pb-5">
                        <EvaluationRow evaluation={m.evaluation} />
                        <AnswerList answers={m.answers} />
                        <button onClick={() => router.push(`/${locale}/admin/students/${m.user_id}`)} className="mt-3 text-xs font-semibold text-purple-400 hover:underline">
                          {t('view_history')} →
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  )
}

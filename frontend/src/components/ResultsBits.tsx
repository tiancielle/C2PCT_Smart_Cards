'use client'

/** Small read-only blocks shared by the student history and session library pages. */

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import ReactMarkdown from 'react-markdown'
import { generateGroupSummary, type AnswerRecord, type GroupSessionResults, type MemberEvaluation } from '@/lib/api'
import { PHASE_LABELS } from '@/store/useSessionStore'
import type { CardPhase } from '@/types'

export const panel = { background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }
const inner = { background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }

export const phaseLabel = (p: string | null) => (p && PHASE_LABELS[p as CardPhase]) || p || ''

export function formatDate(iso: string | null, locale: string) {
  return iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : ''
}

export function StatusBadge({ status }: { status: string }) {
  const t = useTranslations('admin.views')
  const done = status === 'completed'
  return (
    <span className={'px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ' + (done ? 'bg-green-600/15 text-green-500' : 'bg-amber-500/15 text-amber-500')}>
      {done ? t('status_completed') : t('status_active')}
    </span>
  )
}

export function AnswerList({ answers }: { answers: AnswerRecord[] }) {
  const t = useTranslations('admin.views')
  return (
    <div className="flex flex-col gap-3">
      {answers.map((a, i) => (
        <div key={i} className="p-4 rounded-2xl" style={inner}>
          <div className="flex justify-between items-start gap-3 mb-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{phaseLabel(a.phase)}</p>
              <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{a.question_text}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-xs" style={{ color: 'var(--text-muted)' }}>
              {a.time_spent_seconds != null && <span>{a.time_spent_seconds}s</span>}
              {a.rating === 'like' && <span>👍</span>}
              {a.rating === 'dislike' && <span>👎</span>}
            </div>
          </div>
          <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>
            {a.user_answer || <span className="italic opacity-50">{t('no_answer')}</span>}
          </p>
          {a.user_questions && (
            <p className="text-xs mt-2 italic" style={{ color: 'var(--text-muted)' }}>❓ {a.user_questions}</p>
          )}
        </div>
      ))}
    </div>
  )
}

export function EvaluationRow({ evaluation }: { evaluation: MemberEvaluation | null }) {
  const t = useTranslations('admin.views')
  if (!evaluation) return null
  const items = [
    [t('confidence'), evaluation.post_confidence],
    [t('satisfaction'), evaluation.post_satisfaction],
    [t('cognitive_load'), evaluation.post_cognitive_load],
  ].filter(([, v]) => v != null)
  if (!items.length && !evaluation.transition_reflection) return null
  return (
    <div className="flex flex-wrap gap-2 items-center text-xs mb-3">
      <span className="font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{t('evaluation')}:</span>
      {items.map(([label, v]) => (
        <span key={String(label)} className="px-2 py-1 rounded-lg" style={inner}>{label} <b>{v}/10</b></span>
      ))}
      {evaluation.transition_reflection && <span className="italic" style={{ color: 'var(--text-secondary)' }}>“{evaluation.transition_reflection}”</span>}
    </div>
  )
}

export function GroupAnswerList({ answers }: { answers: GroupSessionResults['group_answers'] }) {
  const t = useTranslations('admin.views')
  const shown = answers.filter(g => g.answer?.trim() || g.justification?.trim())
  if (!shown.length) return <p className="text-sm italic" style={{ color: 'var(--text-muted)' }}>{t('no_group_answers')}</p>
  return (
    <div className="flex flex-col gap-3">
      {shown.map((g, i) => (
        <div key={i} className="p-4 rounded-2xl" style={inner}>
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{phaseLabel(g.phase)}</p>
          {g.question_text && <p className="font-semibold text-sm mb-2" style={{ color: 'var(--text-primary)' }}>{g.question_text}</p>}
          {g.answer && <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>{g.answer}</p>}
          {g.justification && <p className="text-xs italic mt-2" style={{ color: 'var(--text-muted)' }}>{g.justification}</p>}
        </div>
      ))}
    </div>
  )
}

/** Saved synthesis; the host or an admin can (re)generate it. */
export function SynthesisBox({ sessionId, summary, canGenerate, onChange }: {
  sessionId: string
  summary: string | null
  canGenerate: boolean
  onChange: (summary: string) => void
}) {
  const t = useTranslations('admin.views')
  const locale = useLocale()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function generate() {
    setBusy(true)
    setError(false)
    try {
      onChange(await generateGroupSummary(sessionId, locale))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="p-6 rounded-3xl" style={{ ...panel, borderColor: 'rgba(124,58,237,0.35)' }}>
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="text-lg font-bold text-purple-400">📊 {t('synthesis')}</h2>
        {canGenerate && (
          <button onClick={generate} disabled={busy} className="px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50" style={{ background: 'linear-gradient(135deg, #7c3aed, #6d28d9)' }}>
            {busy ? t('generating') : summary ? t('regenerate') : t('generate')}
          </button>
        )}
      </div>
      {summary ? (
        <div className="prose prose-sm max-w-none text-sm" style={{ color: 'var(--text-primary)' }}><ReactMarkdown>{summary}</ReactMarkdown></div>
      ) : (
        <p className="text-sm italic" style={{ color: 'var(--text-muted)' }}>{t('no_synthesis')}</p>
      )}
      {error && <p className="text-red-500 text-sm mt-3">{t('synthesis_error')}</p>}
    </section>
  )
}

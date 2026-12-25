'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/useAuthStore'
import { useTranslations, useLocale } from 'next-intl'
import type { Card, CardsGroupedByPhase } from '@/types'

import { API_URL } from '@/lib/config'

const TRANSLATION_LOCALES = ['fr', 'es', 'ar'] as const
type TranslationLocale = (typeof TRANSLATION_LOCALES)[number]
type Translations = Partial<Record<TranslationLocale, string>>

const EMPTY_TRANSLATIONS: Translations = { fr: '', es: '', ar: '' }

export default function AdminCardsPage() {
  const t = useTranslations('admin')
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()

  const [cardsGrouped, setCardsGrouped] = useState<CardsGroupedByPhase | null>(null)
  const [loading, setLoading] = useState(true)

  // Form State 
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [formPhase, setFormPhase] = useState('understand')
  const [formText, setFormText] = useState('')
  const [formOrder, setFormOrder] = useState(0)
  const [formFos, setFormFos] = useState('generalized')
  const [formTranslations, setFormTranslations] = useState<Translations>(EMPTY_TRANSLATIONS)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'admin') {
      router.replace(`/${locale}/dashboard`)
      return
    }
    loadCards()
  }, [isAuthenticated, user, locale, router])

  async function loadCards() {
    setLoading(true)
    try {
      const res = await fetch(`${API_URL}/api/cards`)
      if (res.ok) {
        setCardsGrouped(await res.json())
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  function setTranslation(loc: TranslationLocale, value: string) {
    setFormTranslations(prev => ({ ...prev, [loc]: value }))
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    try {
      // Drop empty translation entries so we don't overwrite existing ones with blanks
      const cleanedTranslations = Object.fromEntries(
        Object.entries(formTranslations).filter(([, v]) => (v ?? '').trim().length > 0)
      )

      const payload = {
        phase: formPhase,
        question_text: formText,
        order_in_phase: formOrder,
        fos_type: formFos === 'generalized' ? null : formFos,
        translations: Object.keys(cleanedTranslations).length > 0 ? cleanedTranslations : null
      }

      const url = editingCardId ? `${API_URL}/api/cards/${editingCardId}` : `${API_URL}/api/cards`
      const method = editingCardId ? 'PUT' : 'POST'

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      })

      if (res.ok) {
        setEditingCardId(null)
        setFormText('')
        setFormOrder(0)
        setFormTranslations(EMPTY_TRANSLATIONS)
        loadCards()
      } else {
        alert(t('cards.error_save'))
      }
    } catch (e) {
      console.error(e)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm(t('cards.confirm_delete'))) return
    try {
      const res = await fetch(`${API_URL}/api/cards/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (res.ok) {
        loadCards()
      } else {
        alert(t('cards.error_delete'))
      }
    } catch (e) {
      console.error(e)
    }
  }

  function startEdit(card: Card) {
    setEditingCardId(card.id)
    setFormPhase(card.phase)
    setFormText(card.question_text)
    setFormOrder(card.order_in_phase)
    setFormFos(card.fos_type || 'generalized')
    setFormTranslations({ ...EMPTY_TRANSLATIONS, ...(card.translations || {}) })
  }

  function cancelEdit() {
    setEditingCardId(null)
    setFormText('')
    setFormOrder(0)
    setFormFos('generalized')
    setFormTranslations(EMPTY_TRANSLATIONS)
  }

  if (loading && !cardsGrouped) return <div className="p-8">{t('loading')}</div>

  const allCards: Card[] = cardsGrouped
    ? Object.values(cardsGrouped).flatMap((cards: Card[] | undefined) => cards ?? [])
    : []

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-6 text-[var(--text-primary)]">{t('cards.title')}</h1>

      <div className="mb-8 p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
        <h2 className="text-lg font-semibold mb-4 text-[var(--text-primary)]">
          {editingCardId ? t('cards.edit_card') : t('cards.add_card')}
        </h2>
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="flex gap-4">
            <div className="flex-1">
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">{t('cards.phase')}</label>
              <select
                value={formPhase}
                onChange={e => setFormPhase(e.target.value)}
                className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                <option value="understand">{t('cards.phases.understand')}</option>
                <option value="decompose">{t('cards.phases.decompose')}</option>
                <option value="structure">{t('cards.phases.structure')}</option>
                <option value="transfer_generalize">{t('cards.phases.transfer')}</option>
                <option value="communicate">{t('cards.phases.communicate')}</option>
                <option value="evaluate_improve">{t('cards.phases.evaluate')}</option>
                <option value="metacognition">{t('cards.phases.metacognition')}</option>
              </select>
            </div>
            <div className="w-24">
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">{t('cards.order')}</label>
              <input
                type="number"
                value={formOrder}
                onChange={e => setFormOrder(parseInt(e.target.value) || 0)}
                className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              />
            </div>
            <div className="flex-1">
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">{t('cards.fos_type')}</label>
              <select
                value={formFos}
                onChange={e => setFormFos(e.target.value)}
                className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                <option value="generalized">{t('cards.fos_options.generalized')}</option>
                <option value="student">{t('cards.fos_options.student')}</option>
                <option value="teacher">{t('cards.fos_options.teacher')}</option>
                <option value="researcher">{t('cards.fos_options.researcher')}</option>
                <option value="instructional_designer">{t('cards.fos_options.instructional_designer')}</option>
                <option value="organization">{t('cards.fos_options.organization')}</option>
                <option value="decision_maker">{t('cards.fos_options.decision_maker')}</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">{t('cards.question_text')}</label>
            <input
              type="text"
              required
              value={formText}
              onChange={e => setFormText(e.target.value)}
              className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              placeholder={t('cards.question_placeholder')}
            />
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)]">
            <label className="block text-xs font-bold text-[var(--text-muted)] mb-2 uppercase">
              {t('cards.translations')}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {TRANSLATION_LOCALES.map(loc => (
                <div key={loc}>
                  <label className="block text-[10px] font-bold text-[var(--text-muted)] mb-1 uppercase">
                    {t(`cards.locales.${loc}`)}
                  </label>
                  <input
                    type="text"
                    dir={loc === 'ar' ? 'rtl' : 'ltr'}
                    value={formTranslations[loc] ?? ''}
                    onChange={e => setTranslation(loc, e.target.value)}
                    className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                    placeholder={t('cards.translation_placeholder')}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-2 mt-2">
            <button type="submit" className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700">
              {editingCardId ? t('cards.update') : t('cards.add')}
            </button>
            {editingCardId && (
              <button type="button" onClick={cancelEdit} className="px-4 py-2 bg-gray-600 text-white font-bold rounded-lg hover:bg-gray-700">
                {t('cards.cancel')}
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
        <table className="w-full text-left text-sm text-[var(--text-primary)]">
          <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] uppercase text-xs text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">{t('cards.phase')}</th>
              <th className="px-4 py-3">{t('cards.order')}</th>
              <th className="px-4 py-3">{t('cards.fos_type')}</th>
              <th className="px-4 py-3">{t('cards.question_text')}</th>
              <th className="px-4 py-3">{t('cards.translations')}</th>
              <th className="px-4 py-3 text-right">{t('cards.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {allCards.map((c) => {
              const cardTranslations: Translations = c.translations || {}
              return (
                <tr key={c.id} className="border-b border-[var(--border-subtle)] last:border-0 hover:bg-[var(--bg-elevated)]">
                  <td className="px-4 py-3">{c.phase}</td>
                  <td className="px-4 py-3">{c.order_in_phase}</td>
                  <td className="px-4 py-3">{c.fos_type || t('cards.fos_options.generalized')}</td>
                  <td className="px-4 py-3">{c.question_text}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      {TRANSLATION_LOCALES.map(loc => {
                        const has = !!(cardTranslations[loc] && cardTranslations[loc]!.trim().length > 0)
                        return (
                          <span
                            key={loc}
                            title={has ? cardTranslations[loc] : t('cards.translation_missing')}
                            className={
                              'px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ' +
                              (has
                                ? 'bg-green-600/20 text-green-500'
                                : 'bg-[var(--bg-base)] text-[var(--text-muted)] border border-[var(--border-subtle)]')
                            }
                          >
                            {loc}
                          </span>
                        )
                      })}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button onClick={() => startEdit(c)} className="text-blue-500 font-semibold hover:underline">{t('cards.modify')}</button>
                    <button onClick={() => handleDelete(c.id)} className="text-red-500 font-semibold hover:underline">{t('cards.delete')}</button>
                  </td>
                </tr>
              )
            })}
            {allCards.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-[var(--text-muted)]">{t('cards.no_cards')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
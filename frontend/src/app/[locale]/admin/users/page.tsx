'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/useAuthStore'
import { useTranslations, useLocale } from 'next-intl'
import type { UserProfile } from '@/lib/api-auth'
import CountrySelect from '@/components/CountrySelect'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

const ROLES = ['participant', 'teacher', 'admin'] as const
const FOS = ['students', 'teachers', 'researchers', 'instructional designers', 'organisations', 'decision makers']
const EDUCATION = ['high_school', 'bachelor', 'master', 'phd', 'other']
const LEVELS = ['none', 'beginner', 'intermediate', 'advanced', 'expert']
const LANGUAGES = ['fr', 'en', 'es', 'ar']

type AdminUser = UserProfile & { session_count: number }

type UserForm = {
  email: string
  password: string
  role: (typeof ROLES)[number]
  discipline: string
  niveau_etude: string
  experience_ia: string
  experience_recherche: string
  pays: string
  langue: string
}

const EMPTY_FORM: UserForm = {
  email: '',
  password: '',
  role: 'participant',
  discipline: '',
  niveau_etude: '',
  experience_ia: '',
  experience_recherche: '',
  pays: '',
  langue: '',
}

const ROLE_BADGE: Record<string, string> = {
  admin: 'bg-purple-600/20 text-purple-500',
  teacher: 'bg-green-600/20 text-green-500',
  participant: 'bg-[var(--bg-base)] text-[var(--text-muted)] border border-[var(--border-subtle)]',
}

const inputClass = 'w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
const labelClass = 'block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase'

export default function AdminUsersPage() {
  const t = useTranslations('admin')
  const tAuth = useTranslations('auth')
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()

  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')

  const [editingUserId, setEditingUserId] = useState<string | null>(null)
  const [form, setForm] = useState<UserForm>(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'admin') {
      router.replace(`/${locale}/dashboard`)
    }
  }, [isAuthenticated, user, locale, router])

  const loadUsers = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set('q', search.trim())
      if (roleFilter) params.set('role', roleFilter)
      const res = await fetch(`${API_URL}/api/admin/users?${params}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (res.ok) {
        setUsers(await res.json())
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [search, roleFilter, token])

  // Debounce the search box so we don't hit the API on every keystroke
  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'admin') return
    const timer = setTimeout(loadUsers, 250)
    return () => clearTimeout(timer)
  }, [loadUsers, isAuthenticated, user])

  function setField<K extends keyof UserForm>(key: K, value: UserForm[K]) {
    setForm(prev => ({ ...prev, [key]: value }))
  }

  function errorMessage(status: number, detail: unknown): string {
    if (status === 409) return tAuth('error_exists')
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg)
    return t('users.error_save')
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    setSaving(true)
    try {
      // Empty selects mean "not set"; a blank password on edit means "keep current"
      const payload: Record<string, string | null> = {
        email: form.email.trim(),
        role: form.role,
        discipline: form.discipline || null,
        niveau_etude: form.niveau_etude || null,
        experience_ia: form.experience_ia || null,
        experience_recherche: form.experience_recherche || null,
        pays: form.pays || null,
        langue: form.langue || null,
      }
      if (form.password) payload.password = form.password
      // The backend refuses self role changes; don't send it for our own row
      if (editingUserId === user?.id) delete payload.role

      const url = editingUserId ? `${API_URL}/api/admin/users/${editingUserId}` : `${API_URL}/api/admin/users`
      const method = editingUserId ? 'PATCH' : 'POST'

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      })

      if (res.ok) {
        cancelEdit()
        loadUsers()
      } else {
        const data = await res.json().catch(() => ({}))
        setFormError(errorMessage(res.status, data.detail))
      }
    } catch (e) {
      console.error(e)
      setFormError(t('users.error_save'))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(target: AdminUser) {
    if (!confirm(t('users.confirm_delete', { email: target.email }))) return
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${target.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (res.ok) {
        if (editingUserId === target.id) cancelEdit()
        loadUsers()
      } else {
        alert(t('users.error_delete'))
      }
    } catch (e) {
      console.error(e)
    }
  }

  function startEdit(u: AdminUser) {
    setEditingUserId(u.id)
    setFormError(null)
    setForm({
      email: u.email,
      password: '',
      role: u.role,
      discipline: u.discipline ?? '',
      niveau_etude: u.niveau_etude ?? '',
      experience_ia: u.experience_ia ?? '',
      experience_recherche: u.experience_recherche ?? '',
      pays: u.pays ?? '',
      langue: u.langue ?? '',
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function cancelEdit() {
    setEditingUserId(null)
    setForm(EMPTY_FORM)
    setFormError(null)
  }

  if (!isAuthenticated || user?.role !== 'admin') return null

  const editingSelf = editingUserId !== null && editingUserId === user.id

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <button
        onClick={() => router.push(`/${locale}/admin`)}
        className="text-sm mb-4 transition-opacity hover:opacity-70 text-[var(--text-muted)]"
      >
        {t('users.back')}
      </button>
      <h1 className="text-2xl font-bold mb-6 text-[var(--text-primary)]">{t('users.title')}</h1>

      <div className="mb-8 p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
        <h2 className="text-lg font-semibold mb-4 text-[var(--text-primary)]">
          {editingUserId ? t('users.edit_user') : t('users.add_user')}
        </h2>
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>{tAuth('email')}</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={e => setField('email', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>
                {tAuth('password')}
              </label>
              <input
                type="password"
                required={!editingUserId}
                minLength={8}
                autoComplete="new-password"
                value={form.password}
                onChange={e => setField('password', e.target.value)}
                className={inputClass}
                placeholder={editingUserId ? t('users.password_keep') : tAuth('password_min')}
              />
            </div>
            <div>
              <label className={labelClass}>{t('users.role')}</label>
              <select
                value={form.role}
                onChange={e => setField('role', e.target.value as UserForm['role'])}
                disabled={editingSelf}
                title={editingSelf ? t('users.own_role_locked') : undefined}
                className={inputClass + ' disabled:opacity-50'}
              >
                {ROLES.map(r => <option key={r} value={r}>{t(`users.roles.${r}`)}</option>)}
              </select>
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>{tAuth('discipline')}</label>
              <select value={form.discipline} onChange={e => setField('discipline', e.target.value)} className={inputClass}>
                <option value="">—</option>
                {FOS.map(v => <option key={v} value={v}>{tAuth(`fos.${v}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>{tAuth('niveau_etude')}</label>
              <select value={form.niveau_etude} onChange={e => setField('niveau_etude', e.target.value)} className={inputClass}>
                <option value="">—</option>
                {EDUCATION.map(v => <option key={v} value={v}>{tAuth(`education.${v}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>{tAuth('langue')}</label>
              <select value={form.langue} onChange={e => setField('langue', e.target.value)} className={inputClass}>
                <option value="">—</option>
                {LANGUAGES.map(v => <option key={v} value={v}>{tAuth(`languages.${v}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>{tAuth('experience_ia')}</label>
              <select value={form.experience_ia} onChange={e => setField('experience_ia', e.target.value)} className={inputClass}>
                <option value="">—</option>
                {LEVELS.map(v => <option key={v} value={v}>{tAuth(`levels.${v}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>{tAuth('experience_recherche')}</label>
              <select value={form.experience_recherche} onChange={e => setField('experience_recherche', e.target.value)} className={inputClass}>
                <option value="">—</option>
                {LEVELS.map(v => <option key={v} value={v}>{tAuth(`levels.${v}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>{tAuth('pays')}</label>
              <CountrySelect value={form.pays} onChange={v => setField('pays', v)} className={inputClass} />
            </div>
          </div>

          {formError && <p className="text-sm text-red-500">{formError}</p>}

          <div className="flex gap-2 mt-2">
            <button type="submit" disabled={saving} className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700 disabled:opacity-50">
              {editingUserId ? t('users.update') : t('users.add')}
            </button>
            {editingUserId && (
              <button type="button" onClick={cancelEdit} className="px-4 py-2 bg-gray-600 text-white font-bold rounded-lg hover:bg-gray-700">
                {t('cards.cancel')}
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          type="search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('users.search_placeholder')}
          className={inputClass + ' sm:flex-1'}
        />
        <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)} className={inputClass + ' sm:w-48'}>
          <option value="">{t('users.all_roles')}</option>
          {ROLES.map(r => <option key={r} value={r}>{t(`users.roles.${r}`)}</option>)}
        </select>
      </div>

      <div className="rounded-2xl overflow-x-auto border border-[var(--border-subtle)]">
        <table className="w-full text-left text-sm text-[var(--text-primary)]">
          <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] uppercase text-xs text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">{tAuth('email')}</th>
              <th className="px-4 py-3">{t('users.role')}</th>
              <th className="px-4 py-3">{tAuth('discipline')}</th>
              <th className="px-4 py-3">{t('users.country')}</th>
              <th className="px-4 py-3">{t('users.sessions')}</th>
              <th className="px-4 py-3">{t('users.created')}</th>
              <th className="px-4 py-3 text-right">{t('cards.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id} className="border-b border-[var(--border-subtle)] last:border-0 hover:bg-[var(--bg-elevated)]">
                <td className="px-4 py-3">
                  {u.email}
                  {u.id === user.id && <span className="ml-2 text-xs text-[var(--text-muted)]">({t('users.you')})</span>}
                </td>
                <td className="px-4 py-3">
                  <span className={'px-2 py-0.5 rounded text-[10px] font-bold uppercase ' + (ROLE_BADGE[u.role] ?? ROLE_BADGE.participant)}>
                    {t(`users.roles.${u.role}`)}
                  </span>
                </td>
                <td className="px-4 py-3">{u.discipline || '—'}</td>
                <td className="px-4 py-3">{u.pays || '—'}</td>
                <td className="px-4 py-3">{u.session_count}</td>
                <td className="px-4 py-3">{new Date(u.created_at).toLocaleDateString(locale)}</td>
                <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                  <button onClick={() => router.push(`/${locale}/admin/students/${u.id}`)} className="text-purple-500 font-semibold hover:underline">{t('views.history')}</button>
                  <button onClick={() => startEdit(u)} className="text-blue-500 font-semibold hover:underline">{t('cards.modify')}</button>
                  {u.id !== user.id && (
                    <button onClick={() => handleDelete(u)} className="text-red-500 font-semibold hover:underline">{t('cards.delete')}</button>
                  )}
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-[var(--text-muted)]">
                  {loading ? t('loading') : t('users.no_users')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

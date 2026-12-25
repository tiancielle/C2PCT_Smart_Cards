'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/useAuthStore'
import { useLocale, useTranslations } from 'next-intl'
import type { Workshop } from '@/types'

import { API_URL } from '@/lib/config'

export default function AdminWorkshopsPage() {
  const t = useTranslations('admin_workshops')
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()

  const [workshops, setWorkshops] = useState<Workshop[]>([])
  const [loading, setLoading] = useState(true)
  
  // Form State
  const [editingWorkshopId, setEditingWorkshopId] = useState<string | null>(null)
  const [formName, setFormName] = useState('')

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace(`/${locale}`)
      return
    }
    loadWorkshops()
  }, [isAuthenticated, locale, router])

  async function loadWorkshops() {
    setLoading(true)
    try {
      const res = await fetch(`${API_URL}/api/workshops`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (res.ok) {
        setWorkshops(await res.json())
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    try {
      const payload = { nom: formName }
      
      const res = await fetch(`${API_URL}/api/workshops/${editingWorkshopId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      })

      if (res.ok) {
        setEditingWorkshopId(null)
        setFormName('')
        loadWorkshops()
      } else {
        alert(t('error_update'))
      }
    } catch (e) {
      console.error(e)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm(t('confirm_delete'))) return
    try {
      const res = await fetch(`${API_URL}/api/workshops/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (res.ok) {
        loadWorkshops()
      } else {
        alert(t('error_delete'))
      }
    } catch (e) {
      console.error(e)
    }
  }

  function startEdit(workshop: Workshop) {
    setEditingWorkshopId(workshop.id)
    setFormName(workshop.nom)
  }

  function cancelEdit() {
    setEditingWorkshopId(null)
    setFormName('')
  }

  if (loading && workshops.length === 0) return <div className="p-8">{t('loading')}</div>

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-6 text-[var(--text-primary)]">{t('title')}</h1>
      
      {editingWorkshopId && (
        <div className="mb-8 p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <h2 className="text-lg font-semibold mb-4 text-[var(--text-primary)]">{t('edit_title')}</h2>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">{t('label_name')}</label>
              <input 
                type="text" 
                required
                value={formName} 
                onChange={e => setFormName(e.target.value)}
                className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              />
            </div>
            <div className="flex gap-2 mt-2">
              <button type="submit" className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700">
                {t('btn_update')}
              </button>
              <button type="button" onClick={cancelEdit} className="px-4 py-2 bg-gray-600 text-white font-bold rounded-lg hover:bg-gray-700">
                {t('btn_cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
        <table className="w-full text-left text-sm text-[var(--text-primary)]">
          <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] uppercase text-xs text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">{t('table_th_name')}</th>
              <th className="px-4 py-3">{t('table_th_created')}</th>
              <th className="px-4 py-3">{t('table_th_participants')}</th>
              <th className="px-4 py-3 text-right">{t('table_th_actions')}</th>
            </tr>
          </thead>
          <tbody>
            {workshops.map((w) => (
              <tr key={w.id} className="border-b border-[var(--border-subtle)] last:border-0 hover:bg-[var(--bg-elevated)]">
                <td className="px-4 py-3 font-semibold">{w.nom}</td>
                <td className="px-4 py-3">{new Date(w.created_at).toLocaleDateString(locale)}</td>
                <td className="px-4 py-3">{w.participants?.length || 0}</td>
                <td className="px-4 py-3 text-right space-x-2">
                  {w.admin_id === user?.id && (
                    <>
                      <button onClick={() => startEdit(w)} className="text-blue-500 font-semibold hover:underline">{t('btn_rename')}</button>
                      <button onClick={() => handleDelete(w.id)} className="text-red-500 font-semibold hover:underline">{t('btn_delete')}</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {workshops.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-[var(--text-muted)]">{t('no_workshops')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
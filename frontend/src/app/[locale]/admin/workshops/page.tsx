'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/useAuthStore'
import { useLocale } from 'next-intl'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

export default function AdminWorkshopsPage() {
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()

  const [workshops, setWorkshops] = useState<any[]>([])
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
        alert('Erreur lors de la mise à jour')
      }
    } catch (e) {
      console.error(e)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Voulez-vous vraiment supprimer cet atelier et toutes ses données (invitations, membres) ?')) return
    try {
      const res = await fetch(`${API_URL}/api/workshops/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (res.ok) {
        loadWorkshops()
      } else {
        alert('Erreur lors de la suppression')
      }
    } catch (e) {
      console.error(e)
    }
  }

  function startEdit(workshop: any) {
    setEditingWorkshopId(workshop.id)
    setFormName(workshop.nom)
  }

  function cancelEdit() {
    setEditingWorkshopId(null)
    setFormName('')
  }

  if (loading && workshops.length === 0) return <div className="p-8">Chargement...</div>

  // As a global admin, you might see all workshops here if we change the backend endpoint,
  // but currently /api/workshops returns workshops where the user is a participant.
  // Assuming the super-admin is added to all, or you have a specific admin route. 
  // For now, this lists the user's administrated workshops.

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-6 text-[var(--text-primary)]">Gestion des Ateliers</h1>
      
      {editingWorkshopId && (
        <div className="mb-8 p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <h2 className="text-lg font-semibold mb-4 text-[var(--text-primary)]">Modifier l'atelier</h2>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">Nom de l'atelier</label>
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
                Mettre à jour
              </button>
              <button type="button" onClick={cancelEdit} className="px-4 py-2 bg-gray-600 text-white font-bold rounded-lg hover:bg-gray-700">
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
        <table className="w-full text-left text-sm text-[var(--text-primary)]">
          <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] uppercase text-xs text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">Nom</th>
              <th className="px-4 py-3">Créé le</th>
              <th className="px-4 py-3">Participants</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {workshops.map((w: any) => (
              <tr key={w.id} className="border-b border-[var(--border-subtle)] last:border-0 hover:bg-[var(--bg-elevated)]">
                <td className="px-4 py-3 font-semibold">{w.nom}</td>
                <td className="px-4 py-3">{new Date(w.created_at).toLocaleDateString()}</td>
                <td className="px-4 py-3">{w.participants?.length || 0}</td>
                <td className="px-4 py-3 text-right space-x-2">
                  {w.admin_id === user?.id && (
                    <>
                      <button onClick={() => startEdit(w)} className="text-blue-500 font-semibold hover:underline">Renommer</button>
                      <button onClick={() => handleDelete(w.id)} className="text-red-500 font-semibold hover:underline">Supprimer</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {workshops.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-[var(--text-muted)]">Aucun atelier trouvé.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

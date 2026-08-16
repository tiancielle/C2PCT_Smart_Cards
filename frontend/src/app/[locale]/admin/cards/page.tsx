'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/useAuthStore'
import { useLocale } from 'next-intl'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

export default function AdminCardsPage() {
  const locale = useLocale()
  const router = useRouter()
  const { user, token, isAuthenticated } = useAuthStore()

  const [cardsGrouped, setCardsGrouped] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  
  // Form State
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [formPhase, setFormPhase] = useState('understand')
  const [formText, setFormText] = useState('')
  const [formOrder, setFormOrder] = useState(0)
  const [formFos, setFormFos] = useState('generalized')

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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    try {
      const payload = {
        phase: formPhase,
        question_text: formText,
        order_in_phase: formOrder,
        fos_type: formFos === 'generalized' ? null : formFos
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
        loadCards()
      } else {
        alert('Erreur lors de la sauvegarde')
      }
    } catch (e) {
      console.error(e)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Voulez-vous vraiment supprimer cette carte ?')) return
    try {
      const res = await fetch(`${API_URL}/api/cards/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (res.ok) {
        loadCards()
      } else {
        alert('Erreur lors de la suppression')
      }
    } catch (e) {
      console.error(e)
    }
  }

  function startEdit(card: any) {
    setEditingCardId(card.id)
    setFormPhase(card.phase)
    setFormText(card.question_text)
    setFormOrder(card.order_in_phase)
    setFormFos(card.fos_type || 'generalized')
  }

  function cancelEdit() {
    setEditingCardId(null)
    setFormText('')
    setFormOrder(0)
    setFormFos('generalized')
  }

  if (loading && !cardsGrouped) return <div className="p-8">Chargement...</div>

  const allCards = cardsGrouped ? Object.values(cardsGrouped).flat() : []

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-6 text-[var(--text-primary)]">Gestion des Cartes</h1>
      
      <div className="mb-8 p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
        <h2 className="text-lg font-semibold mb-4 text-[var(--text-primary)]">
          {editingCardId ? 'Modifier la carte' : 'Ajouter une carte'}
        </h2>
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="flex gap-4">
            <div className="flex-1">
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">Phase</label>
              <select 
                value={formPhase} 
                onChange={e => setFormPhase(e.target.value)}
                className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                <option value="understand">Comprendre</option>
                <option value="decompose">Décomposer</option>
                <option value="structure">Structurer</option>
                <option value="transfer_generalize">Transférer</option>
                <option value="communicate">Communiquer</option>
                <option value="evaluate_improve">Évaluer</option>
                <option value="metacognition">Métacognition</option>
              </select>
            </div>
            <div className="w-24">
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">Ordre</label>
              <input 
                type="number" 
                value={formOrder} 
                onChange={e => setFormOrder(parseInt(e.target.value) || 0)}
                className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              />
            </div>
            <div className="flex-1">
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">FOS Type</label>
              <select 
                value={formFos} 
                onChange={e => setFormFos(e.target.value)}
                className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                <option value="generalized">Generalized</option>
                <option value="student">Student</option>
                <option value="teacher">Teacher</option>
                <option value="researcher">Researcher</option>
                <option value="instructional_designer">Instructional Designer</option>
                <option value="organization">Organization</option>
                <option value="decision_maker">Decision Maker</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-[var(--text-muted)] mb-1 uppercase">Texte de la question</label>
            <input 
              type="text" 
              required
              value={formText} 
              onChange={e => setFormText(e.target.value)}
              className="w-full p-2 rounded-lg bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              placeholder="Ex: Quel est le problème exact ?"
            />
          </div>
          <div className="flex gap-2 mt-2">
            <button type="submit" className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700">
              {editingCardId ? 'Mettre à jour' : 'Ajouter'}
            </button>
            {editingCardId && (
              <button type="button" onClick={cancelEdit} className="px-4 py-2 bg-gray-600 text-white font-bold rounded-lg hover:bg-gray-700">
                Annuler
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
        <table className="w-full text-left text-sm text-[var(--text-primary)]">
          <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] uppercase text-xs text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">Phase</th>
              <th className="px-4 py-3">Ordre</th>
              <th className="px-4 py-3">FOS</th>
              <th className="px-4 py-3">Question</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {allCards.map((c: any) => (
              <tr key={c.id} className="border-b border-[var(--border-subtle)] last:border-0 hover:bg-[var(--bg-elevated)]">
                <td className="px-4 py-3">{c.phase}</td>
                <td className="px-4 py-3">{c.order_in_phase}</td>
                <td className="px-4 py-3">{c.fos_type || 'general'}</td>
                <td className="px-4 py-3">{c.question_text}</td>
                <td className="px-4 py-3 text-right space-x-2">
                  <button onClick={() => startEdit(c)} className="text-blue-500 font-semibold hover:underline">Modifier</button>
                  <button onClick={() => handleDelete(c.id)} className="text-red-500 font-semibold hover:underline">Supprimer</button>
                </td>
              </tr>
            ))}
            {allCards.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-[var(--text-muted)]">Aucune carte trouvée.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

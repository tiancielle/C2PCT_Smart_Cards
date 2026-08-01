'use client'

/**
 * Zustand auth store — persisted to sessionStorage.
 *
 * sessionStorage is tab-isolated: each browser tab gets its own auth state.
 * This allows multiple test sessions to run in parallel without interfering.
 * Data survives F5 page refreshes but is cleared when the tab is closed.
 *
 * We use Zustand's createJSONStorage() helper which lazy-evaluates
 * the storage object (only on the client), making it fully SSR-safe.
 */

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { UserProfile } from '@/lib/api-auth'

interface AuthState {
  token: string | null
  user: UserProfile | null
  isAuthenticated: boolean

  setAuth: (token: string, user: UserProfile) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      isAuthenticated: false,

      setAuth: (token, user) =>
        set({ token, user, isAuthenticated: true }),

      logout: () =>
        set({ token: null, user: null, isAuthenticated: false }),
    }),
    {
      name: 'c2pct-auth',
      // createJSONStorage lazily accesses sessionStorage only on the client —
      // this is the correct SSR-safe pattern for Next.js App Router.
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    },
  ),
)

'use client'

/**
 * Zustand auth store — persisted to localStorage.
 * Stores the JWT token and user profile. Cleared on logout.
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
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
      // Use sessionStorage so each tab (including private windows) has
      // an independent session — prevents cross-tab logout interference.
      storage: typeof window !== 'undefined'
        ? {
            getItem: (key: string) => {
              const value = window.sessionStorage.getItem(key)
              return value ? JSON.parse(value) : null
            },
            setItem: (key: string, value: unknown) => {
              window.sessionStorage.setItem(key, JSON.stringify(value))
            },
            removeItem: (key: string) => {
              window.sessionStorage.removeItem(key)
            },
          }
        : undefined,
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    },
  ),
)

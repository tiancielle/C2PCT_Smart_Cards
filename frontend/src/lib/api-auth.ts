/**
 * Typed API functions for authentication.
 * Lives in lib/api.ts alongside existing card/session functions.
 */

import { API_URL } from '@/lib/config'

export interface TokenResponse {
  access_token: string
  token_type: string
  expires_in: number
}

export interface UserProfile {
  id: string
  email: string
  role: 'participant' | 'teacher' | 'admin'
  discipline: string | null
  niveau_etude: string | null
  experience_ia: string | null
  experience_recherche: string | null
  pays: string | null
  langue: string | null
  created_at: string
}

export interface RegisterPayload {
  email: string
  password: string
  discipline?: string
  niveau_etude?: string
  experience_ia?: string
  experience_recherche?: string
  pays?: string
  langue?: string
}

export interface LoginPayload {
  email: string
  password: string
}

export async function authRegister(payload: RegisterPayload): Promise<TokenResponse> {
  const res = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (res.status === 409) throw new Error('email_exists')
  if (res.status === 429) throw new Error('too_many_attempts')
  if (!res.ok) throw new Error('register_failed')
  return res.json() as Promise<TokenResponse>
}

export async function authLogin(payload: LoginPayload): Promise<TokenResponse> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (res.status === 401) throw new Error('invalid_credentials')
  if (res.status === 429) throw new Error('too_many_attempts')
  if (!res.ok) throw new Error('login_failed')
  return res.json() as Promise<TokenResponse>
}

export async function authMe(token: string): Promise<UserProfile> {
  const res = await fetch(`${API_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new Error('unauthorized')
  return res.json() as Promise<UserProfile>
}

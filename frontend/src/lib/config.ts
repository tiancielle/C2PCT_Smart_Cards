/**
 * Backend base URL, inlined at build time.
 *   - set (e.g. http://localhost:8000): local dev, the backend runs on another origin
 *   - empty string: same origin; production behind Caddy calls /api/... relatively
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

/** WebSocket base URL: NEXT_PUBLIC_WS_URL, else derived from API_URL, else the page's own host. */
export function wsBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL
  if (API_URL) return API_URL.replace(/^http/, 'ws') // http → ws, https → wss
  const { protocol, host } = window.location
  return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}`
}

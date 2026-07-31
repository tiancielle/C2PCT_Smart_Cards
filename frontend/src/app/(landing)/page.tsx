import { redirect } from 'next/navigation'

/**
 * Root page — redirects immediately to the default locale landing page.
 * next-intl middleware handles this automatically in production,
 * but this ensures Next.js always has a valid root route during development.
 */
export default function RootPage() {
  redirect('/en')
}

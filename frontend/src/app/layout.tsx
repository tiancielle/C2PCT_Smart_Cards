/**
 * Root layout — minimal wrapper.
 * The actual html/body/lang/dir are managed by [locale]/layout.tsx
 * which also injects NextIntlClientProvider.
 */

import './globals.css'

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}

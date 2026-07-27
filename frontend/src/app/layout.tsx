import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'C2PCT Smart Cards — Think Deeper, Solve Better',
  description:
    'The C2PCT Card Deck guides you through Computational Thinking methodology — framing problems, designing solutions, and iterating with intention.',
  keywords: ['C2PCT', 'computational thinking', 'problem solving', 'card deck', 'CHAABI'],
  openGraph: {
    title: 'C2PCT Smart Cards',
    description: 'An interactive card deck to guide your Computational Thinking process.',
    type: 'website',
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full flex flex-col antialiased" style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}>
        {children}
      </body>
    </html>
  )
}

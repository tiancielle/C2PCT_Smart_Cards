import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages } from 'next-intl/server'
import { routing } from '@/i18n/routing'
import '../globals.css'

export const metadata: Metadata = {
  title: 'C2PCT Smart Cards — Think Deeper, Solve Better',
  description:
    'The C2PCT Card Deck guides you through Computational Thinking methodology — framing problems, designing solutions, and iterating with intention.',
  keywords: ['C2PCT', 'computational thinking', 'problem solving', 'card deck'],
  openGraph: {
    title: 'C2PCT Smart Cards',
    description: 'An interactive card deck to guide your Computational Thinking process.',
    type: 'website',
  },
}

type Locale = 'en' | 'fr' | 'es' | 'ar'

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  // Validate locale
  if (!routing.locales.includes(locale as Locale)) {
    notFound()
  }

  const messages = await getMessages()

  // Arabic uses RTL direction
  const dir = locale === 'ar' ? 'rtl' : 'ltr'

  return (
    <html lang={locale} dir={dir} className="h-full" data-scroll-behavior="smooth">
      <body
        className="min-h-full flex flex-col antialiased"
        style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}
      >
        <NextIntlClientProvider messages={messages}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  )
}

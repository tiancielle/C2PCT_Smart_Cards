import { type NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts')

const nextConfig: NextConfig = {
  // Self-contained server (.next/standalone/server.js) for the Docker image only.
  // Set by frontend/Dockerfile; left off otherwise (next dev, next start, Vercel).
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
}

export default withNextIntl(nextConfig)

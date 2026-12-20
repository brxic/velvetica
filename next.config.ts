import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  distDir: process.env.VELVETIA_QA_DIST_DIR || '.next',
  outputFileTracingIncludes: {
    '/api/routes/plan': ['./routing-assets/*.gpkg'],
  },
  async headers() {
    return ['/sw.js', '/pwa-build.js'].map((source) => ({
      source,
      headers: [
        { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
        { key: 'Service-Worker-Allowed', value: '/' },
      ],
    }))
  },
}

export default nextConfig

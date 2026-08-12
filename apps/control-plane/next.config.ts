import type { NextConfig } from 'next';

/**
 * Security headers for the Control Plane (PROMPT 10 hardening).
 *
 * CSP note: Next.js injects inline bootstrap scripts for hydration, and the
 * app uses Tailwind + CSS-in-JS, so `script-src`/`style-src` must include
 * 'unsafe-inline' (React escapes all content — there is no
 * dangerouslySetInnerHTML anywhere in the app). Everything else is locked
 * down: no frames, no external origins, and `connect-src` is derived from the
 * configured API + realtime endpoints (never a wildcard).
 */
const API_ORIGIN = process.env.NEXT_PUBLIC_API_URL
  ? new URL(process.env.NEXT_PUBLIC_API_URL).origin
  : 'http://localhost:4000';
const REALTIME_ORIGIN = process.env.NEXT_PUBLIC_REALTIME_URL
  ? new URL(process.env.NEXT_PUBLIC_REALTIME_URL).origin
  : 'http://localhost:5000';

const isDev = process.env.NODE_ENV === 'development';

const connectSrc = [
  "'self'",
  API_ORIGIN,
  REALTIME_ORIGIN,
  // WebSocket upgrade of the realtime origin (same host, ws scheme).
  `ws://${new URL(REALTIME_ORIGIN).host}`,
  `wss://${new URL(REALTIME_ORIGIN).host}`,
].join(' ');

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  // Only advertise HSTS over HTTPS; localhost dev uses plain HTTP.
  ...(isDev
    ? []
    : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
];

const nextConfig: NextConfig = {
  transpilePackages: ['@aevora/ui', '@aevora/contracts'],
  output: 'standalone',
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;

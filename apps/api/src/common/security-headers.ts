import type { NextFunction, Request, Response } from 'express';

/**
 * Security response headers for the API. The API is JSON-only, so the CSP is
 * maximally restrictive (no scripts, styles, frames, or nested navigation).
 * Exceptions: none — document any future deviation here.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  // HSTS only makes sense over HTTPS; set unconditionally here because the
  // API is always served behind TLS in real environments.
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

'use client';

/**
 * In-memory credential hand-off between the login page and the org-onboarding
 * flow. The onboarding screen must re-login after creating the first org (the
 * token predates the membership, so it embeds no orgId), but the password must
 * never touch sessionStorage/localStorage — a single XSS or browser extension
 * read would exfiltrate it. Module state is cleared on reload and on logout,
 * and survives only client-side navigation within the same tab.
 */

interface CachedCredentials {
  email: string;
  password: string;
}

let credentials: CachedCredentials | null = null;

export function cacheCredentials(next: CachedCredentials): void {
  credentials = next;
}

export function useCachedCredentials(): CachedCredentials | null {
  return credentials;
}

export function clearCredentials(): void {
  credentials = null;
}

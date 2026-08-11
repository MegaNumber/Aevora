# ADR-0014: Authentication provider — OIDC front door

- **Status:** Accepted (target); interim in-repo auth remains until integration
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The platform must not build a password store in production. It needs OIDC/OAuth2,
SSO readiness, MFA, and B2B org management. Options researched via gravity index.

## Decision

- **Target: OIDC/OAuth2 front door.** Researched options:
  - **Clerk** (gravity recommendation): managed, Next.js-native, SSO/MFA/RBAC,
    B2B organization management, fastest time-to-production.
  - **Keycloak**: self-hosted, full control, when data-residency or vendor
    constraints demand on-prem identity.
  - Considered: Auth0 (enterprise customization), Frontegg (B2B admin),
    OneLogin (traditional enterprise IAM).
- **Interim (implemented):** in-repo scrypt + HS256 JWT keeps the slice
  self-contained and testable. The claim contract `{ sub, email, orgId, role }`
  is already IdP-shaped, so the guards change once when the OIDC front door
  lands.
- **Sessions:** short-lived access tokens; rotating refresh tokens in httpOnly,
  Secure, SameSite cookies (roadmap); nothing secret in the browser.

## Consequences

- No password storage in production; SSO-ready.
- One integration to do well; the auth contract (claims + guards) is stable.
- Provider choice (Clerk vs Keycloak) finalized at integration time per
  operating rules — this ADR sets the criteria, not the vendor.

## Alternatives considered

- Continue in-repo auth in production — rejected: password stores, MFA, and SSO
  are not core competency.
- AWS Cognito — viable if AWS is the deployment target; re-evaluated then.

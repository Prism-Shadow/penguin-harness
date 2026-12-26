# Auth

## Overview

Authentication, system-level authorization, and session persistence for PenguinHarness. Owns credential verification, pluggable authentication factors, session persistence, and authorization checks for HTTP and WebSocket boundaries.

## Boundary

`@prismshadow/penguin-library-auth` separates identity governance into three contracts:

- {@link Authenticator}: mechanism-agnostic request verification (local API token or session cookies), factor-based login via contributed {@link AuthFactor} slots, and logout.
- {@link Authorizer}: evaluates principal privilege (`admin`) and authentication-method requirements (`amr`, including `"human"` for interactive non-token sessions) against a verified {@link AuthContext}.
- {@link AuthSessions}: server-side session store backing HttpOnly cookies. Stores only token hashes, records RFC 8176 authentication method references (`amr`), and slides renewable expiry in place.

**Current scope and non-goals:**

- Principal directory management (`Users`, `UsersRepo`, admin user administration, and account profile/draft/background storage) currently lives in this package alongside `AuthService` and `AdminService`.
- Host clock, runtime auth state, and configuration loading arrive through injected host ports (`AuthClock`, `AuthRuntimeState`, `AuthConfig`).
- Product-level transport management (HTTP/SSE and Terminal connections) stays outside this package; live-connection checks use non-renewing session liveness verification.

## Invariants

> **Fail-closed credential precedence.** An explicit `Authorization: Bearer` header outranks ambient session cookies; an invalid or empty Bearer token fails with 401 and never falls back to a cookie session.

> **Mechanism-agnostic authentication.** Adding a new authentication factor contributes to {@link Authenticator} and enforces through {@link Authorizer} without modifying session storage or HTTP middleware.

# Auth

## Overview

Authentication, system-level authorization, and session persistence for PenguinHarness. Owns credential verification, multi-factor challenge orchestration, session lifecycle and revocation events, and authorization checks for HTTP and WebSocket boundaries.

## Boundary

`@prismshadow/penguin-library-auth` separates identity governance into three contracts:

- {@link Authenticator}: the mechanism-agnostic authentication orchestrator. On the data plane it verifies inbound request credentials (Bearer tokens via {@link TokenVerifier} or session cookies via {@link AuthSessions}), reports session liveness, and exposes session-revocation events. On the control plane it runs primary authentication and multi-factor challenges through contributed {@link AuthFactor} and {@link AuthPolicy} slots without hardcoding specific mechanisms.
- {@link Authorizer}: the system-level authorization evaluator. Routes and relays query it against a verified {@link AuthContext} for privilege (`admin`), interactive human presence (`human`), and required authentication factors (`amr`) rather than scattering ad-hoc role or session-origin checks.
- {@link AuthSessions}: the persisted server-side session store backing HttpOnly cookies. It stores only token hashes, records RFC 8176 authentication method references (`amr`), slides renewable expiry in place, and emits revocation events whenever sessions are deleted so long-lived transports can terminate affected connections without this package knowing about SSE or WebSockets.

Legacy transition contracts ({@link Auth}, {@link Admin}, {@link FirstAdminCreatedHook}, {@link LiveStreamRegistry}, and {@link AccountDataModule}) remain temporarily co-located while callers and sibling L1 packages migrate to {@link Authenticator}, {@link Authorizer}, {@link AuthSessions}, and the dedicated principal/setting domains.

**Non-goals:**

- Principal directory management (`Users`, user creation, profile storage) belongs to `library/principal`.
- Host clock, logging, and configuration loading belong to `library/sys`, `library/log`, and `library/setting`.
- Product-level transport registry and connection teardown belong to `library/http` and `library/terminal` subscribing to {@link AuthSessions} revocation events.

## Invariants

> **Single-use, attempt-bounded challenges.** A multi-factor challenge created by {@link Authenticator} expires automatically, binds every subsequent factor to the original principal, burns after five failed attempts, and is deleted before any session cookie is minted.

> **Fail-closed credential precedence.** An explicit `Authorization: Bearer` header outranks ambient session cookies; an invalid Bearer token fails with 401 and never falls back to a cookie session.

> **Mechanism-agnostic session enforcement.** Adding a new authentication factor or second-factor policy (such as TOTP 2FA) contributes to {@link Authenticator} and enforces through {@link Authorizer} without modifying core session storage or HTTP middleware.

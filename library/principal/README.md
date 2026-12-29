# @prismshadow/penguin-library-principal

## Overview

Durable user identity records, the {@link Users} directory contract, the {@link Admin} user-management contract, and the {@link UserInfo} public projection over {@link Db} for L1+.

## Boundary

Durable identity storage and principal contracts are separated from credential verification, session issuance, and cross-domain provisioning so authentication and upper-layer domains reference user records without coupling to login or project mechanics. {@link Users} defines the persistence contract over {@link UserRow} (insert, lookup by ID, ascending listing by creation time and ID, count, password-hash update, partial profile updates, and deletion), implemented by {@link UsersRepo} over {@link Db}; {@link Admin} defines the user-management capability contract (list, create, password reset, delete) and {@link ADMIN_USER_ID} names the built-in admin principal. Public API responses project {@link UserRow} through {@link toUserInfo} into {@link UserInfo}, stripping `passwordHash` and omitting unset nullable profile fields (`displayName`, `avatar`) so surfaces fall back to `userId` and the letter placeholder.

**Non-goals:** No password hashing, session issuance, HTTP cookie or token verification, first-admin seeding, or account-data stores (`@prismshadow/penguin-library-auth`), no cross-domain project provisioning or session revocation orchestration (implemented above L1 by the server's `AdminService`), no DDL ownership (the `users` table schema lives in `SCHEMA_SQL` in `@prismshadow/penguin-library-db`), and no domain-specific RBAC (such as Project or Organization membership).

## Invariants

### Immutable user identifier

> A user's `userId` (`users.user_id`) is supplied at creation and never mutated by {@link UsersRepo}; updates to credentials and profile fields only match rows by `WHERE user_id = ?`.

Changing primary identifiers breaks foreign references, session attribution, and audit trails across L1+ domains.

### Credential exclusion and omitted unset profile fields

> {@link toUserInfo} never copies `passwordHash` into {@link UserInfo}, and omits `displayName` and `avatar` whenever their stored value is `null`.

Returning password hashes exposes stored credential material to callers, while emitting `null` instead of omitting unset profile fields breaks client fallbacks.

### Selective, no-op-safe profile patching

> {@link UsersRepo.updateProfile} leaves omitted keys (`undefined`) untouched, clears keys set to `null`, replaces string values, and issues no SQL when neither field is present.

Treating absent patch keys as clears erases unrelated profile fields, and issuing an `UPDATE` with an empty `SET` list fails in SQLite.

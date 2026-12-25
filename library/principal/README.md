# @prismshadow/penguin-library-principal

## Overview

L1 principal directory contracts, durable user identity records, and public user view projection over {@link Db} for L1+.

## Boundary

Durable identity storage is separated from credential verification, session issuance, and admin workflows so authentication and upper-layer domains can reference principal records without coupling to login mechanics. Built over {@link Db}, this package holds the user identity contracts and repository extracted from `@prismshadow/penguin-library-auth` as the foundation for the principal directory.

{@link Users} defines the persistence contract over {@link UserRow} (insert, lookup by ID, ascending listing by creation time and ID, count, password-hash update, partial profile updates, and deletion), implemented by {@link UsersRepo} over {@link Db}. Because inbound HTTP middleware and route gates only need to resolve who a session's user ID names, {@link UserFinder} (also implemented by {@link UsersRepo}) narrows that surface to `findById(userId)`, keeping route assembly decoupled from write and listing authority.

Public API responses project {@link UserRow} through {@link toUserInfo} into {@link UserInfo}, stripping `passwordHash` and omitting unset nullable profile fields (`displayName`, `avatar`) so surfaces fall back to `userId` and the letter placeholder.

**Non-goals:** No password hashing, session issuance, HTTP cookie or token verification, first-admin seeding, or account-data stores (owned by `@prismshadow/penguin-library-auth`), no DDL ownership (the `users` table schema currently resides in `SCHEMA_SQL` in `@prismshadow/penguin-library-db`), no domain-specific RBAC (such as Project or Organization membership), and no agent or service principal tables yet.

## Invariants

### Immutable principal identifier

> A user's `userId` (`users.user_id`) is supplied at creation and never mutated by {@link UsersRepo}; updates to credentials and profile fields only match rows by `WHERE user_id = ?`.

Changing primary principal identifiers breaks foreign references, session attribution, and audit trails across L1+ domains.

### Credential exclusion and omitted unset profile fields

> {@link toUserInfo} never copies `passwordHash` into {@link UserInfo}, and omits `displayName` and `avatar` whenever their stored value is `null`.

Returning password hashes exposes stored credential material to callers, while emitting `null` instead of omitting unset profile fields breaks client fallbacks.

### Selective, no-op-safe profile patching

> {@link UsersRepo.updateProfile} leaves omitted keys (`undefined`) untouched, clears keys set to `null`, replaces string values, and issues no SQL when neither field is present.

Treating absent patch keys as clears would erase unrelated profile fields, and issuing an `UPDATE` with an empty `SET` list fails in SQLite.

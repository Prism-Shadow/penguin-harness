# PRFC-0035 Database with HMR

[中文版](PRFC-0035-database-with-hmr.zh.md)

- Feature Name: `database-with-hmr`
- Start Date: 2026-12-25
- Category: Harness / Runtime
- Related: [PRFC-0001](./PRFC-0001-module.md), [PRFC-0002](./PRFC-0002-hmr.md), [PRFC-0003](./PRFC-0003-plugin.md), [PRFC-0007](./PRFC-0007-schema-migrations.md)

## Summary
[summary]: #summary

This RFC defines how a single host-owned SQLite database cooperates with [hot module replacement](./PRFC-0002-hmr.md#guide-level-explanation) and [modular plugins](./PRFC-0003-plugin.md#guide-level-explanation). The host runtime owns the connection lifetime across platform swaps, while an option-free database module collects typed, expand-only schema statements contributed by domain modules and plugins, applies them in deterministic safety order inside composable savepoints, and only then publishes narrow query access to downstream repositories.

## Motivation
[motivation]: #motivation

[PRFC-0007](./PRFC-0007-schema-migrations.md#motivation) established that a hot-swapped platform generation runs against a live database and may roll back to its predecessor if boot fails, requiring additive (`swapSafe`) schema evolution. As the server decomposed into independent domain libraries and hot-loadable plugins under [PRFC-0001](./PRFC-0001-module.md#guide-level-explanation) and [PRFC-0003](./PRFC-0003-plugin.md#guide-level-explanation), three structural tensions emerged:

1. **Centralized monolithic schema vs. domain ownership**: Keeping every table in a single base schema file forces the lowest-level database package to know about every upper-layer business domain and makes it impossible for external plugins to declare their own tables alongside built-in domains.
2. **Untyped raw SQL strings vs. safe cross-module ordering**: Accepting raw SQL strings on a plugin slot either leaves cross-module ordering fragile (a plugin creating an index on a newly added column before another module's `ALTER TABLE` runs) or tempts the host into fragile runtime SQL regex parsing to classify and guard DDL.
3. **Bootstrap circularity and option creep**: Querying the database before the module tree boots to decide which plugins to load forces pre-boot partial schema application, skip-sets, and plugin-lifecycle hooks onto the database module, breaking its L1 boundary and causing double schema execution on cold starts.

At the same time, multiple repositories and migration steps executing raw top-level `BEGIN` / `COMMIT` / `ROLLBACK` statements cannot compose safely inside enclosing transactions, and short-lived external CLI processes touching a live server's database file must not mutate schema beneath active prepared statements.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

Think of the database under HMR as four clean boundaries:

### 1. One host-owned connection, narrow query capability

The runtime process opens the single SQLite connection once (with WAL mode, busy timeout, and foreign keys enabled) and holds it for the entire process lifetime across every HMR swap. Inside each booted platform generation, the database module receives that raw connection handle with **zero options**, runs all contributed schemas, and publishes a query-only capability exposing statement preparation and execution — never connection closure.

External short-lived tools (such as status probes or token-minting CLI commands) never share the server's migrating opener. They use dedicated non-migrating connection modes: read-only mode (refusing file creation and all writes at the driver boundary) or existing-only mode (enforcing foreign keys and busy timeout with zero DDL).

### 2. Decentralized schema ownership through typed SQL markers

The database module owns no business tables. Every domain library and plugin declares its own tables as a schema contribution attached to the database module's schema slot.

Instead of passing raw strings or inventing a custom ORM DSL, contributors write ordinary SQLite SQL wrapped in lightweight typed marker classes:

- **`SqlStatement`** — concrete base class for any SQLite DDL statement, usable directly as an untyped escape hatch (for views, triggers, or other valid SQLite DDL) so contributors are never locked out.
- **`CreateTable`** — idempotent `CREATE TABLE IF NOT EXISTS ...`.
- **`AddColumn`** — a single `ALTER TABLE ... ADD COLUMN ...` statement, treated as idempotent when the column already exists. New columns must be nullable or carry a default value so an older generation can still insert rows after an HMR rollback.
- **`CreateIndex`** — idempotent `CREATE INDEX IF NOT EXISTS ...`.
- **`DropIndex`** — idempotent `DROP INDEX IF EXISTS ...` for retiring superseded derived indexes (never data).
- **`ExpandStep`** — a named, synchronous, one-time data transform or backfill recorded in the shared named migration ledger.

No runtime SQL parser or regex classifier is involved: the marker type itself declares the staging phase.

### 3. Deterministic phase staging across independent modules

Because modules and plugins are registered independently, a plugin may add an index on a column that another domain module adds via `AddColumn`, or a view that reads tables from two domains. The database module gathers every schema contribution across the whole tree and executes them in a fixed safety order before publishing query access:

1. All declarative statements run atomically inside a single savepoint in five phases:
   `CreateTable` -> `AddColumn` -> `CreateIndex` -> `DropIndex` -> other `SqlStatement`s.
2. All `ExpandStep`s execute once in declaration order through the shared named migration ledger, rejecting duplicate step names before any schema statement runs.

### 4. Composable nested transactions

Every multi-statement write in repositories, schema application, and migration runners uses uniquely named SQLite `SAVEPOINT` frames rather than top-level `BEGIN` / `COMMIT` / `ROLLBACK`. Any operation can nest cleanly inside another transaction and roll back its own frame on error without corrupting outer frames or losing the original thrown error.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Connection lifecycle and access modes

The database layer distinguishes four synchronous connection modes by process ownership:

| Mode | File creation | PRAGMAs | Schema / migrations | Intended caller |
| --- | --- | --- | --- | --- |
| Bare | Creates parent dirs & file | WAL, `busy_timeout`, `foreign_keys` | None | Host runtime before booting the module tree |
| Migrating | Creates parent dirs & file | WAL, `busy_timeout`, `foreign_keys` | Applies caller-supplied schemas | Standalone tools and isolated domain tests |
| Existing-only | Refuses missing file | `busy_timeout`, `foreign_keys` | None | Short-lived external writers (CLI) against a live server |
| Read-only | Refuses missing file & writes | `busy_timeout`, driver `readOnly` | None | External status probes and read-only inspectors |

Across an HMR swap ([PRFC-0002](./PRFC-0002-hmr.md#reference-level-explanation)), the host runtime keeps the single bare connection open in its resource registry. Each new platform generation instantiates a fresh database module over that same handle. Because no downstream consumer receives `close()`, disposing the outgoing module tree leaves the handle intact for the successor.

### Zero-option database module and bootstrap order

The database module accepts only the host connection handle — no skip lists, no post-schema callbacks, no plugin-phase partitions, and no plugin error-attribution maps.

For this to hold without pre-boot schema hacks, plugin selection must not depend on querying domain tables in the database before the module tree boots. Boot plugin resolution belongs outside the database (for example, in a root plugin lockfile and project configuration files); any database-backed reconciliation runs only after the module tree — and therefore the database module and all domain repositories — is up.

### Schema statement validation and execution

During module setup, the database module validates every contribution on its schema slot before executing any SQL:

1. Every contribution must be a dense array whose elements structurally match a `SqlStatement` (string `kind` and `sql`) or an `ExpandStep` (non-empty string `name` and synchronous function `up`). Structural matching avoids cross-bundle `instanceof` fragility when plugins carry their own SDK copy.
2. If any contribution is malformed, setup fails before executing any sibling schema.
3. Duplicate `ExpandStep` names across any set of contributions are rejected before declarative DDL executes.
4. `ExpandStep` callbacks must be synchronous because the underlying connection and savepoint frame are synchronous; they receive a narrow query-only `Db` handle (`prepare` and `exec`, never `close()`) that is revoked when the callback returns, and async functions or returned `Promise` values are rejected.
5. Declarative DDL executes inside one savepoint in phase order (`CreateTable` -> `AddColumn` -> `CreateIndex` -> `DropIndex` -> other `SqlStatement`). In the `AddColumn` phase, SQLite's `duplicate column name:` error is treated as an idempotent no-op; any other error aborts and rolls back the entire declarative savepoint.
6. Each `ExpandStep` executes as a `swapSafe: true` entry in the shared forward-only named migration ledger (`schema_migrations`), committing its work together with its ledger row in one savepoint.

### Forward-only named migrations, HMR rollback, and pre-v0.3.0 compatibility

Named migrations ([PRFC-0007](./PRFC-0007-schema-migrations.md#reference-level-explanation)) use a strictly forward-only ledger (`schema_migrations`, keyed by immutable names rather than sequential version numbers), avoiding numbering collisions across parallel development branches and plugins:

- **No destructive `down` or `rollbackTo` path**: SQLite recovery relies on backups and expand-contract forward evolution rather than destructive table/column-dropping `down` handlers.
- **Tolerant shared ledger**: Unknown ledger entries written by plugins, newer builds, or legacy 0.2.x releases are ignored rather than rejected, allowing HMR rollbacks and independent plugin `ExpandStep`s to coexist cleanly.
- **Swap-path contract isolation**: Narrowing contract steps (`swapSafe: false`) never run through the schema slot or on a hot-swap path; they are deferred until a cold restart owns the database exclusively.
- **No table-dropping primitive on the schema slot**: Hot-swapping or unloading a plugin leaves its persisted tables intact rather than risking user data loss.
- **Isolated pre-v0.3.0 compatibility (`compat.ts`)**: All legacy v0.2.x upgrade bridges that do not fit declarative `DbModule.schemas` (pre-boot `sessions.last_active_at` backfill and obsolete `goal_state` / `org_chat_*` table drops) live in a single server compatibility module (`packages/server/src/hmr/compat.ts`) scheduled for deletion in **v0.3.0**.

### Nested savepoint protocol

Savepoint frames use monotonically unique names (`sp_<n>`) so nested calls across arbitrary call stacks never collide. On normal return, the frame executes `RELEASE SAVEPOINT`; on throw, it executes `ROLLBACK TO SAVEPOINT` followed by `RELEASE SAVEPOINT`, swallowing only secondary cleanup errors if an outer frame already rolled back so the original error always propagates intact.

## Invariants
[invariants]: #invariants

### Host-owned connection lifetime

> Across every [hot swap](./PRFC-0002-hmr.md#guide-level-explanation), the host runtime retains exclusive ownership of the database connection lifetime while modules receive only query access.

The host creates and closes the single writer handle; the database capability published to the module tree never exposes connection teardown. Allowing any platform module or plugin to close or swap the connection would invalidate sibling repositories' prepared statements and break HMR isolation.

### Zero-option decentralized schema initialization

> However [modules](./PRFC-0001-module.md#guide-level-explanation) and [plugins](./PRFC-0003-plugin.md#guide-level-explanation) are composed, the database module stays option-free and applies all contributed domain schemas before publishing query access to any consumer.

Schema definitions belong to the modules that own the data, not to the base database layer, and the database module carries no host-specific lifecycle hooks or pre-applied skip sets. Violating this couples the L1 database boundary to upper-layer bootstrap mechanics and reintroduces circular startup dependencies.

### Expand-only hot-swap safety

> Across any failed [hot swap](./PRFC-0002-hmr.md#guide-level-explanation) or rollback, schema contributions applied through the database slot leave existing tables and columns readable and writable by the previous generation.

Every schema slot primitive is additive or affects only derived indexes, and every one-time step runs as an expand step in the named ledger that tolerates unknown future entries. Dropping tables, removing columns, or adding non-defaulted required columns during a hot swap would break the predecessor generation immediately upon rollback and risk losing user data.

### Non-migrating external access

> Whenever an external process accesses a live server's database, it performs no schema mutations or migrations.

Short-lived CLI tools and status probes open the database strictly in existing-only or read-only mode. Allowing external processes — which may be newer than a running server — to execute DDL would mutate tables beneath live prepared statements or create empty databases as a side effect of read-only inspection.

## Drawbacks
[drawbacks]: #drawbacks

- **Discipline for untyped `SqlStatement`**: Because `SqlStatement` is an open escape hatch, a contributor could technically place a destructive statement inside `new SqlStatement(...)` and bypass the expand-only discipline; enforcement for the escape hatch relies on review rather than an embedded SQL parser.
- **Shared table namespace**: All domains and plugins share one SQLite schema namespace without automatic prefix rewriting. Cooperative naming conventions prevent collisions today, while strict isolation across untrusted third-party plugins remains an open problem.
- **Per-schema boilerplate**: Moving tables out of a monolithic file adds a small schema component in each domain library and requires isolated unit tests to pass the schemas they exercise explicitly.
- **Append-only column ordering**: Just as noted in [PRFC-0007](./PRFC-0007-schema-migrations.md#drawbacks), `AddColumn` appends columns at the end of existing tables, so upgraded databases and fresh databases may have different physical column orders for semantically identical schemas.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Typed marker classes without regex vs. raw SQL string inspection**: Parsing arbitrary SQLite DDL with regular expressions is brittle (comments, quoted identifiers, triggers, multi-statement strings) and encourages building a maintenance-heavy ad-hoc parser. Typed marker classes make phase classification exact and trivial while keeping `SqlStatement` open for views, triggers, and future SQLite features.
- **Single shared database vs. one SQLite connection per plugin**: Opening a separate database file and connection per plugin multiplies WAL files, file descriptors, backup complexity, and cross-domain joins when most plugins need few or no tables at all. Keeping one shared SQLite handle keeps resource usage bounded.
- **Structured SQL tables vs. generic `plugin_kv` store**: Forcing plugins into a key-value table gives up relational queries, indexes, foreign keys, and SQLite tooling, and is postponed as a separate optional convenience rather than a replacement for real tables.
- **Zero-option database module vs. pre-boot partial schema application**: Passing skip lists, plugin-phase partitions, and post-builtin callbacks into the database module leaks higher-layer plugin orchestration into L1. Resolving boot plugins outside the database removes the cycle cleanly.

## Prior art
[prior-art]: #prior-art

- **Expand / contract (parallel change) database evolution**: Established in zero-downtime rolling deployments (and cited in [PRFC-0007](./PRFC-0007-schema-migrations.md#prior-art)). HMR faces the same constraint under a tighter failure mode: a newly booted generation may roll back in-process within seconds.
- **SQLite nested `SAVEPOINT` semantics**: SQLite natively supports nested named savepoints inside an active transaction, making savepoint-based helpers the standard way to compose transactional units across independent repositories.
- **Modular plugin schema hooks** (such as WordPress / Drupal / Backstage plugin database registries): Domain modules register their own migrations against a shared ledger keyed by module or step name rather than a single global integer version.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Table-name collision governance across third-party plugins**: Two independent third-party plugins could both declare a table with the same unprefixed name (for example, `auth` or `items`). Naming conventions (such as package-scoped prefixes) vs. mechanical namespace enforcement remain to be settled before untrusted multi-party plugin ecosystems scale.
- **When a plugin warrants its own database file**: Large or high-churn plugins may eventually benefit from an isolated SQLite file managed alongside the primary database; criteria and backup semantics are out of scope for this RFC.
- **Lightweight `plugin_kv` helper**: Whether simple plugins that only persist small settings should get an optional key-value helper over the shared database is deferred.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Per-plugin table prefix conventions or static manifest lint**: Tooling can validate that third-party plugins prefix table names with their plugin identifier without introducing runtime SQL parsing.
- **Dedicated secondary databases**: High-volume subsystems (for example, analytical traces or fleet caches) could adopt the same zero-option database module pattern over separate named handles while keeping the same typed schema primitives and savepoint contract.
- **v0.3.0 removal of legacy compatibility bridges**: Delete `packages/server/src/hmr/compat.ts` and its two host boot hooks once v0.2.x databases exit the supported upgrade window, leaving zero legacy migration glue.

---

## Changes

### v1.1.0

- Standardized on a strictly forward-only `schema_migrations` ledger (retiring destructive `down` / `rollbackTo`), scoped the narrow `Db` handle passed to `ExpandStep` and `Migration` callbacks, and isolated all pre-v0.3.0 DB compatibility bridges in `packages/server/src/hmr/compat.ts` for removal in v0.3.0.

### v1.0.0

- Initial version defining host-owned HMR SQLite connection lifecycle, zero-option decentralized `DbModule` schema slot, typed expand-only SQL statement markers, and composable savepoint transactions.

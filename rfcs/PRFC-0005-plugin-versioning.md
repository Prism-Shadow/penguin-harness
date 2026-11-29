# PRFC-0005 Plugin Versioning

[中文版](PRFC-0005-plugin-versioning.zh.md)

> **Source**: `rfcs/PRFC-0005-plugin-versioning.md` from the design repository [penguin-harness-design](https://github.com/Prism-Shadow/penguin-harness-design) — a draft, see design PR [#106](https://github.com/Prism-Shadow/penguin-harness-design/pull/106) (draft), revised in main-repository PR [#1242](https://github.com/Prism-Shadow/penguin-harness/pull/1242).
> **Rev**: v2.0.0; the conventions for this surface are in [README.md](README.md), and changes from version to version are recorded in `## Changes` at the end.

- Feature Name: `plugin-versioning`
- Start Date: 2026-09-02
- PRFC PR: [Prism-Shadow/penguin-harness#1242](https://github.com/Prism-Shadow/penguin-harness/pull/1242) (superseding draft [Prism-Shadow/penguin-harness-design#106](https://github.com/Prism-Shadow/penguin-harness-design/pull/106))
- Implementation PR: not started
- Depends on: [PRFC-0001](./PRFC-0001-module.md) "Module Architecture", [PRFC-0003](./PRFC-0003-plugin.md) "Plugin Architecture", PRFC-0004 "Plugin Scope"
- Related: [PRFC-0027](./PRFC-0027-plugin-features.md) "Plugin Features" ([Prism-Shadow/penguin-harness#1957](https://github.com/Prism-Shadow/penguin-harness/pull/1957))

## Summary
[summary]: #summary

One installation loads at most one copy of any plugin package into its single module tree — no nested multi-version copies and no backtracking version solver. Plugin versioning, inter-plugin compatibility, and reproducible deployment are separated into four orthogonal layers: `plugin.version` communicates a library's state; `plugin.dep.<pkg>.version` communicates what version a consumer was written against; `plugin.dep.iface` carries static structural interface contracts (`ifaces.json`) with contract versions (in the COM and GLIBC tradition) so an important provider can serve legacy contracts from its single installed copy across both breaking type changes and semantic drift; and `freeze installation` separates each Project's loose requirement table from the server's lock for deterministic production replication. Consumers keep `@Use()` zero-option — contract versions are stamped automatically at build time from the interfaces actually bound by `@Use()` (never from bare `import type` references) — while feature taxonomy, `FeatureExpr`, and conditional dependency expansion (such as `TargetFeature`) are specified in [PRFC-0027](./PRFC-0027-plugin-features.md) and integrated here at the versioning and lock boundary. A three-stage static checker (local build, index CI, and pre-install/boot) enforces these rules mechanically.

## Motivation
[motivation]: #motivation

### Background

Plugins are npm packages that add capabilities to this harness, installed into a server's plugin prefix (`<root>/plugins/`, alongside shipped built-in plugins) and wired into the platform's single module tree ([PRFC-0003](./PRFC-0003-plugin.md#reference-level-explanation)). Each `name@version` in the plugin index maps to a single tarball, while the Index Server extracts `ifaces.json` alongside `icon.svg` and `README.md` so dependency and contract metadata can be inspected statically before download. A Project expresses which plugins it asks for in `.project_config.toml` (`[plugins]` and `[plugins.<machineId>]`), and the server loads the process-wide union across its Projects into one module tree checked structurally through `ifaces.json`.

One server hosts multiple Projects at the same time. PRFC-0004 settled the scope of plugin configuration: loading is per-process, while configuration is hierarchical — machine level holds machine facts, project level holds each Project's intent. Two closely linked questions follow: which level versions belong to, and how the installation governs breaking updates across plugin dependencies.

### Problem 1: one server, two Projects, two versions

Picture one server with two Projects open. A sandbox plugin ships v2, which changes the default semantics of masked paths — paths not listed were visible by default in v1, v2 hides them by default. Team A's configuration was written to v1's semantics; following the upgrade would block everything their build scripts need to read. Team B needs a new isolation dimension that only exists in v2. Operations has only this one server.

If arbitrary per-Project version pins were allowed to mean "load two copies of the same plugin side by side," the system would gain the ability to express a conflict that the single module tree cannot carry — whoever writes conflicting pins, the runtime's only move is to fail.

### Problem 2: breaking updates, dependencies, and reproducibility

Now add inter-plugin dependencies: plugin A depends on plugin B, and B releases a breaking update (`0.1 -> 0.2`, or `v1 -> v2`).

- **The ordinary case is a breaking type change**: methods are renamed, parameter shapes tighten, or return types change.
- **The extreme case is type-preserving semantic drift** (the GLIBC problem): the interface signature looks unchanged, yet the runtime contract shifted underneath callers compiled against the earlier version.

Four constraints rule out the usual package-manager answers:

1. **No multi-version copies or SAT solver**: the installation runs one flat module tree and one `node_modules/<name>` per package.
2. **No delegating plugin-to-plugin dependencies to npm `package.json#dependencies`**: desktop installations without npm (`direct-install`) refuse packages with npm runtime dependencies, and letting `npm install` pull plugin dependencies silently would violate upfront user consent and bypass verified release channels.
3. **Production needs deterministic replication (`freeze installation`)**: loose Project tables express intent (including platform-independent plugin names that expand via features such as `TargetFeature`), while operations need a formal server-side lock — specifying exact resolved versions, merged features, and `sha512` integrity for every materialized package — to reproduce a known-good installation without drift.
4. **Plugins are increasingly written by AI agents as well as humans**: any API surface that splits truth between TypeScript types and free-form decorator version options invites hallucinated version strings and silent drift. Good design makes the wrong thing unrepresentable and enforces the rules with static checkers rather than discipline.

### Why it must be answered now

When these boundaries are drawn decides how hard the ecosystem becomes to govern, test, and secure. Settling the single-copy rule, the four-layer split, build-time static contract binding, static checkers, and the loose-table/lock contract now keeps the platform free of a version solver and free of silent background installs before the first inter-plugin dependencies arrive.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Four orthogonal layers

Every concern in plugin versioning and reproducibility lives in one place:

| Layer | Role | Where it lives |
|---|---|---|
| `plugin.version` | Signals the library's own release state to humans, registries, and update checks | The plugin's `package.json` and index entry |
| `plugin.dep.<pkg>.version` | Signals what version of a dependency a plugin was built against | The consumer's dependency declaration / `ifaces.json` |
| `plugin.dep.iface` | Checks structural shape compatibility without executing plugin code, keyed with contract versions | Generated `ifaces.json` (extracted and served by the Index Server) |
| `freeze installation` | Separates loose per-Project intent from exact server-side truth for production replication | Loose table in `.project_config.toml` → resolved lock on the server |

One installation still holds **one consistent installed copy** of each plugin package. A Project's `[plugins]` table states what it wants in loose terms; the server's lock states what is actually installed and running on this machine.

### Binding dependencies: zero-option `@Use()`, never bare `import type`

A plugin author (human or AI) does **not** pass version strings or feature options to `@Use()`. They write ordinary TypeScript and zero-option `@Use()`:

```ts
import type { BrowserService } from "@penguinharness/browser";

@Component()
export class MyPlugin {
  @Use() private readonly browser!: BrowserService;
}
```

At build time, `gen-ifaces` reads the upstream package's `ifaces.json` and automatically stamps the exact contract version `BrowserService` currently carries into `MyPlugin`'s `ifaces.json` (like a C linker stamping `memcpy@GLIBC_2.14`). Plain `import type` statements used in helper functions or type guards (for example, `import type { CPUTrait }` / `GPUTrait` inside `function isVulkan(...)`) are erased by TypeScript and create **no** runtime dependency — only `@Use()` fields on booted modules and explicit `Deps` components declare install-time requirements. If an author genuinely needs an older contract, they import the provider's named legacy type or subpath (such as `@penguinharness/browser/v1`) so TypeScript checks every call site against the legacy shape itself.

### Interfacing with Plugin Features (`PRFC-0027`, `TargetFeature` example)

Feature taxonomy (`AdditiveFeature` vs. `PartitionFeature`), `FeatureExpr`, and facade-based conditional expansion are defined in [PRFC-0027](./PRFC-0027-plugin-features.md) ("Plugin Features"). From the versioning perspective, a typical case is `TargetFeature`:

- A facade plugin such as `@penguinharness/agent-state-git@0.1.0` declares platform-specific backing packages in its `Deps` component via `TargetFeature` (for example, `@penguinharness/agent-state-git-linux-x64@0.1.0` when `target:linux-x64`, and `@penguinharness/agent-state-git-darwin-arm64@0.1.0` when `target:darwin-arm64`).
- In `.project_config.toml`, the Project writes only the loose facade requirement (`"@penguinharness/agent-state-git" = "*"`) — never `target:*` and never the auto-expanded backing package.
- On a Linux x64 server, the installation expands `ifaces.json` statically before downloading anything, presents both the facade and its matched backing package in one upfront confirmation view, and records both packages' exact versions, the matched `target:linux-x64` hit, and their `sha512` integrities in that server's lock.

Similarly, additive capability features (`kind: "additive"`) unify by set union across consumers on the single installed copy, whereas hardware/execution backend variants (`kind: "config"`, such as CPU vs. CUDA) stay user- or machine-configured rather than forced by downstream code (prefer runtime preference lists like `run({ accelerators: [GPU, CPU] })` over static backend imports). See [PRFC-0027](./PRFC-0027-plugin-features.md#reference-level-explanation) for the full feature rules.

### Handling breaking updates without installing two copies

When a breaking update arrives and consumers cannot all move in lockstep, there are four roads, ordered by scope:

1. **Publish the breaking version as a new plugin.** Change the package name and module name; the two generations coexist cleanly, each occupying its own namespace and interface keys. This remains the right default for ordinary plugins.
2. **Express behavior differences as configuration rather than versions.** When "A wants the old behavior, B wants the new" is a configuration toggle on the same interface, keep one version and evolve settings through the Module's existing `migrations`.
3. **Serve legacy contracts from the single installed copy (COM / GLIBC model).** For important foundational libraries whose dependents upgrade on different schedules, the installation still installs only **one copy** of the library (the resolved newer version), while the library opts in to providing compatibility for one or more previous contract versions. How many old contracts a library carries is a pragmatic choice proportional to how important that library is — ordinary plugins carry only their latest contract at zero extra cost.
4. **Split into two installations.** A Machine is already the unit of "one provision set," with its own data root and lock. When two Projects genuinely require disjoint installed versions of the same plugin, running them on separate installations is the legitimate isolation boundary.

### Upfront consent, conflicts, and freeze

Before any byte is downloaded, the installation face fetches lightweight `ifaces.json` metadata from the Index Server, expands the full dependency closure and feature union statically, and presents every package to install, every dependency upgrade, and every feature elevation in one upfront confirmation pass. Unresolvable conflicts are refused by name on the spot rather than discovered after a restart.

In normal mode, installing or updating resolves the loose Project tables and writes the updated server lock. In **freeze mode**, the server installs strictly from the lock without re-resolving, checks every package's `sha512` integrity, and refuses drift.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Why the tree holds one copy per package

Every interface between platform and plugin is registered in one global table, and whole-tree validation checks every requirement against its provider before any module starts ([PRFC-0001](./PRFC-0001-module.md#reference-level-explanation)). Three independent gates prevent loading two copies of the same package into one tree: module names are unique within the tree, contribution ids are unique within the tree, and a single package name resolves to a single directory in `<root>/plugins/node_modules/`.

Adding a contract-version dimension to interface keys (`<package name>#<export name>@<contract>`) does **not** relax the single-copy rule. It allows **one** installed provider instance to expose more than one named contract side by side, while every consumer in the tree is still type-checked against one coherent global table.

### Separation from npm `package.json#dependencies`

Plugin-to-plugin dependencies are **not** written into npm's `package.json#dependencies`.

- npm `dependencies` stay reserved for pure third-party runtime libraries (bundled into `dist/` by the plugin build, with only approved native addons remaining as runtime npm dependencies).
- Inter-plugin dependencies are declared through Penguin's own metadata (`ifaces.json`, projected from `@Use()` fields and `Deps` components) and installed as top-level packages by Penguin's own installer.

This separation preserves three properties: desktop installations without npm (`direct-install`) can install plugins with inter-plugin dependencies; release-channel `sha512` verification and download progress apply uniformly to every dependency; and nothing downloads silently inside an opaque `npm install` subprocess.

### Consumer binding: zero-option `@Use()` and automatic contract stamping

In the harness kernel, `@Bind("slot.entry.id")` binds the code half of an outgoing contribution, whereas `@Use()` (or `@Use(Module)`) declares an incoming dependency requirement whose interface identity comes from the field's TypeScript type annotation.

**The TypeScript type surface on `@Use()` remains the single source of truth for contract binding:**

- **Automatic contract-version stamping (`gen-ifaces`)**: a contract version identifies the semantic/ABI epoch of an interface — analogous to `GLIBC_2.14` or `IFoo2`, bumped only when a breaking type or semantic change occurs, not on every patch release. At build time, `gen-ifaces` inspects `@Use()` fields on booted modules, reads the upstream package's `ifaces.json` to obtain each referenced interface's contract version, and writes that exact contract version statically into the consumer's `ifaces.json` alongside the consumer's snapshot of the required interface shape.
- **Explicit legacy binding**: when a consumer deliberately targets an older contract, it imports the provider's named legacy type or subpath (e.g. `@x/b/v1`) and binds it with `@Use()`, so `tsc` validates every call site against the legacy shape directly.
- **`import type` stays side-effect-free**: bare `import type` declarations not bound by `@Use()` (such as helper type guards) never register a runtime dependency or contract requirement.
- **Feature requests and conditional dependencies**: how `@Use()` infers `kind: "additive"` features, how pure-content plugins declare dependencies in `Deps`, and how `PartitionFeature` classifiers such as `TargetFeature` expand platform-specific backing packages are defined in [PRFC-0027](./PRFC-0027-plugin-features.md#reference-level-explanation). Under the single-copy rule, every dependency-requested feature must compose additively by set union across all consumers on the installation.

### Provider compatibility: static contract declarations and runtime dispatch

When an upstream plugin ships a breaking change (`v1 -> v2`), it may either drop the old contract (the default for ordinary plugins) or opt in to backward compatibility for one or more previous contracts.

- **Static declarations in `ifaces.json` are required.** Ordinary breaking updates change TypeScript types. Unless the provider statically declares the shape of each legacy contract it claims to support (for example, `@x/b#Foo@2` with the new shape and `@x/b#Foo@1` with the legacy shape `FooV1`), `checkIfaces` has no declaration to compare against the consumer's snapshotted requirement, turning the exact case that needs type checking into an untyped black box. When types are unchanged and only semantics drifted (the GLIBC case), `Foo@1` and `Foo@2` reuse the same interface shape and differ only by contract tag.
- **No metadata or code bloat in practice.**
  1. Structurally compatible additions (new methods, optional parameters, widened inputs, narrowed outputs) already pass `checkIfaces` without bumping the contract version.
  2. Carrying legacy contracts is strictly opt-in by library importance; ordinary plugins expose only their latest contract, and core libraries bound compatibility to a small rolling window.
  3. Full type declarations stay inside each package's `ifaces.json` (fetched on demand from the Index Server alongside `icon.svg` and `README.md`), keeping `index.json` itself compact.
- **Runtime implementation stays flexible.** While the *declaration* of supported contracts is always static, the provider's runtime implementation may back them with separate thin facades, Stripe-style chained adapters (`v1 -> v2 -> v3`), or a custom module resolver factory that dispatches on the requested contract version. Legacy facades are instantiated lazily only when a consumer in the module tree binds that contract.
- **Unmatched contract resolution policy.** Within a compatible major line (`0.x` minor line), consumers resolve to the single installed compatible contract. When a breaking upgrade occurs and the provider declares no matching legacy contract, silently falling back to the latest contract risks semantic or type drift; refusing the unmatched consumer as `unsatisfied` (and surfacing the conflict before install) is the safer default, while the exact fallback/override policy remains open to practical calibration.

### Loose Project tables and the server installation lock (`freeze installation`)

The loose configuration and the exact installed state are intentionally separate:

- **Loose Project table (`.project_config.toml`)**: `[plugins]` and `[plugins.<machineId>]` declare each Project's explicit intent — which top-level plugins it wants, plus optional loose hints (such as a version baseline or user-chosen features). Built-in `PartitionFeature` results (such as `target:linux-x64`) and auto-expanded backing packages are **not** written into `.project_config.toml`. Project tables do not instantiate isolated copies; the server computes the installation-wide closure across its Projects.
- **Server installation lock**: each server installation maintains a formal lock representing the exact resolved plugin set currently materialized in `<root>/plugins/` (which `node_modules` already reflects physically, but without a standardized contract). Each lock entry records:
  - `name` and exact resolved `version` (for every materialized package, including facades, dependencies, and backing packages expanded via `TargetFeature` or other features),
  - resolved `features` (the merged union of Project/user features, dependency-requested additive features, and machine-evaluated `PartitionFeature` hits such as `target:linux-x64`),
  - `integrity` (`sha512-<base64>` of the installed artifact — recorded for npm installs as well as release channels and archives),
  - `source` (`registry`, `channel`, `offline`, `archive`, or `builtin`), and
  - provenance (which loose-table entries or dependents caused it to be installed).
- **Normal vs. freeze mode**:
  - *Normal mode*: fetches `ifaces.json` from the Index Server, resolves loose Project tables + transitive dependencies + features (including `TargetFeature` for the installing machine), presents the complete plan for upfront consent, installs in topological order, and updates the lock (pruning unreferenced backing packages when facades or features are removed).
  - *Freeze mode*: installs strictly from the lock without re-resolving against registries or indexes, verifies every artifact's `sha512` `integrity` before unpacking, and fails closed on any mismatch or missing entry.

### Static checkers, governance, testing, and security

Because contract versions and interface shapes are static semantic symbols, compliance does not depend on human or AI discipline. Three stages of deterministic, zero-execution checks gate the entire lifecycle:

1. **Stage 1 — Local build & check (`tsc` + `gen-ifaces` + `penguin plugin check`)**:
   - *Type & export validity (`tsc`)*: rejects invented interfaces, missing exports, and calls incompatible with a legacy contract's real type.
   - *npm dependency boundary*: refuses builds whose npm `package.json#dependencies` contain another Penguin plugin (detected via `ifaces.json` or index membership), preventing AI or human authors from breaking no-npm desktop installs or bypassing upfront consent.
   - *Provider breaking-change guard*: compares the new build's `ifaces.json` against the previously published version in the index; if a contract still bearing the same contract version (e.g. `Foo@1`) is no longer assignable to the previous shape, the check fails and requires restoring compatibility, bumping the contract version, or publishing under a new package name.
   - *Additive compatibility & graph hygiene*: enforces [PRFC-0027](./PRFC-0027-plugin-features.md#reference-level-explanation)'s compile-time `checkIfaces` additivity proof (`Base + F` assignable to `Base`), rejects dependency cycles, and catches unknown or unused declared dependencies.
2. **Stage 2 — Plugin index CI (`penguin-harness-plugins`)**:
   - *Static reverse-dependency check (Crater-style)*: whenever a provider publishes a new version, CI runs `checkIfaces` statically across every reverse dependent's recorded contract version without executing plugin code.
   - *Legacy contract behavioral tests (catching semantic drift)*: type checking cannot detect type-preserving semantic drift (the GLIBC extreme case); therefore every legacy contract a provider declares (e.g. `Foo@1`) must be covered by automated contract tests that CI runs against the new implementation.
   - *Closure, source precedence, and artifact audit*: verifies that the dependency graph closes within trusted sources (built-in index first, first-source-wins, preventing dependency confusion), extracts and verifies `ifaces.json` alongside deterministic `sha512` digests, and audits against disallowed install scripts.
3. **Stage 3 — Pre-install consent & runtime boot (server + download dock + loader)**:
   - *Zero silent downloads & single upfront consent*: before any tarball is fetched, the installer reads extracted `ifaces.json` metadata to compute the full closure, contract compatibility, and feature union (including `TargetFeature` expansion), surfacing every added package, version upgrade, and feature elevation in one confirmation view (`required by A, B`) and failing fast on unresolvable conflicts.
   - *No silent feature or permission escalation*: if installing plugin A elevates the feature set of an already-installed plugin B, the consent flow explicitly discloses the elevation of B before applying it.
   - *Cross-plugin `checkIfaces` at load time & `freeze` verification*: the loader includes all loaded plugins' `ifaces` (not only the platform's own table) in `checkIfaces` so drifted or manually tampered disk state fails loudly before boot; `freeze` mode enforces exact `sha512` lock integrity.

## Invariants
[invariants]: #invariants

### One copy per installation

> However project plugin tables or inter-plugin dependencies evolve, one installation still loads at most one copy of any plugin package into its module tree.

Every plugin package occupies one identity per installation, matching the global module and interface namespace established by [PRFC-0001](./PRFC-0001-module.md#reference-level-explanation) and [PRFC-0003](./PRFC-0003-plugin.md#reference-level-explanation). Backward compatibility across breaking updates is carried by versioned contracts on that single copy, or by separating packages or installations, never by nesting two copies of the same package in one process. Breaking this property would split the global type and singleton namespace and invalidate whole-tree signature checking.

### Static contract inspectability

> However a provider implements backward compatibility across breaking updates, the contracts it offers and the requirements its consumers bind still remain statically inspectable without executing plugin code.

Both the consumer's required interface shape and contract version and the provider's offered contract versions and shapes are declared as static metadata. Runtime resolvers or adapters may share or compute dispatch behind those declarations, but resolution, type checking, reverse-dependency CI, and pre-install conflict detection never need to run untrusted plugin code. Breaking this property turns breaking type changes into runtime failures and makes upfront compatibility checks impossible.

### Additive dependency features

> However plugin features are categorized or distributed, every feature requested through a plugin dependency still composes additively so one installed copy can satisfy the union of all its consumers.

Because one installation holds a single copy of a dependency, multiple consumers' feature requirements must unify by set union without conflict, aligned with [PRFC-0027](./PRFC-0027-plugin-features.md#invariants). Mutually exclusive variants and execution backends belong to user, machine, or host configuration rather than dependency declarations. Breaking this property reintroduces unresolvable diamond conflicts and backend lock-in under a single-copy installation model.

### Upfront consent and pinned lock integrity

> However dependencies or features are resolved, every package fetched, upgraded, or elevated in features is still consented to before download and pinned by content integrity in the installation lock.

No dependency or feature elevation may download silently as a side effect of installing another package, and every resolved artifact recorded in the server lock carries a verified content digest so frozen installations reproduce identical bytes. Breaking this property undermines both operator visibility and supply-chain integrity.

## Drawbacks
[drawbacks]: #drawbacks

Upgrading a plugin upgrades the whole installation at once. When one Project moves to a new version, other Projects on the same installation move with it; rollback moves the whole installation back together. Hierarchy in configuration (PRFC-0004) and legacy contracts on foundational libraries mitigate this, but both require the plugin author to maintain them — the platform cannot synthesize backward compatibility automatically.

Maintaining legacy contracts adds adapter and test overhead for foundational libraries. Keeping it strictly opt-in (proportionate to how widely a library is depended on) bounds that cost, at the price that ordinary plugins will still break dependents across major updates until those dependents update or the breaking line publishes under a new name.

Maintaining a formal server lock adds state that must stay coherent with the plugin prefix across upgrades, removals, feature toggles, and rollbacks.

Finally, this proposal still gives no in-process answer to "two Projects want two genuinely incompatible installed versions of an ordinary plugin" — only indirect roads, the most thorough of which is splitting into two installations.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

The module tree's value is that the whole of it is signature-checked together. Pinning package identity to one copy per installation is the only position that preserves a single global namespace and reliable singleton identity.

**Zero-option `@Use()` with build-time stamping vs. `@Use(Module, { version?, features? })`.** An options bag on `@Use()` creates two sources of truth — the TypeScript type annotation and the decorator options. In an ecosystem where AI agents write and maintain plugins, free-form `version` and `features` fields invite hallucinated strings and type/version drift. Stamping contract versions automatically from the upstream's `ifaces.json` (like `ld`) keeps the TypeScript type surface as the single source of truth, while leaving bare `import type` references completely side-effect-free.

**Versioned contracts on one copy vs. multi-copy namespacing (`foo@1` + `foo@2` installed together).** v1.0.0 rejected installing two copies of a package side by side under versioned module names, and v2.0.0 keeps that rejection: there is still one installed copy of `foo`, one module instance, and no backtracking version solver. Adding a contract version tag to interface declarations solves a different, narrower problem — letting an important library expose a legacy contract facade from its single copy while keeping whole-tree structural type checking intact.

**Static contract declarations vs. purely dynamic runtime resolvers.** A runtime-only `resolve(version)` function without static contract declarations in `ifaces.json` cannot be checked by `checkIfaces` when types change, cannot be verified by index CI across reverse dependents, and cannot warn users before download. Keeping declarations static while allowing flexible runtime dispatch behind them gets both safety and low implementation overhead.

**Separate inter-plugin dependency metadata vs. npm `package.json#dependencies`.** Reusing npm `dependencies` breaks installations without npm, hides transitive downloads inside `npm install` (violating upfront consent), bypasses release-channel integrity pinning, and leaves `.project_config.toml` out of sync with what the module tree loads.

**Single-copy resolution vs. a SAT / PubGrub version solver.** A multi-version solver exists to search historical version graphs and nest incompatible copies. Under a single-copy installation with rolling compatibility and opt-in legacy contracts, resolution reduces to checking the current resolved set against declared contracts and additive feature unions — linear, predictable, and explainable in one error message.

**One process per version (worker or subprocess isolation).** Introducing a process boundary turns every slot and interface into a serialization protocol, adds lifecycle management, and forfeits signature-level checking across the boundary.

**Doing nothing.** Conflicts still occur, only later at startup as cryptic module-name or type failures, and production deployments remain unreproducible without a lock.

## Prior art
[prior-art]: #prior-art

Existing ecosystems split along whether the host maintains a global name-indexed table, and how they handle backward compatibility once a single copy is shared.

**npm** takes the no-table road: nested `node_modules` lets multiple copies coexist by path, at the cost of broken `instanceof` and duplicated singletons. Notably, npm itself recognizes that this fails for plugins — hence `peerDependencies`, which asks the host for a single shared copy.

**Cargo** enforces unity within a semver-compatible range and permits multiple copies only across incompatible majors, explicitly warning of *version-incompatibility hazards* ("expected X, found X") whenever types from two copies meet on an API boundary. More directly, Cargo's `links` key enforces at most one package per native library name across the entire graph, rejecting duplicates by name at resolution time — the exact rejection shape of our global namespace. Cargo also pioneers **additive feature unification**: features requested by multiple dependents merge by set union into one build, confirming that non-additive features break unification.

**VS Code** sits on the global-table side and matches our package identity model: one copy per extension id (`publisher.name`), no multi-version coexistence, and breaking generations published under a new id when compatibility cannot be preserved.

**GLIBC symbol versioning** (`memcpy@GLIBC_2.14`) solves in-process backward compatibility for a single installed shared library: one `libc.so` serves callers linked against older epochs by tagging symbols with the version where their semantics last changed — recorded automatically by the linker at build time, never hand-typed by application authors.

**COM** (`IFoo` / `IFoo2`) shows the static-type counterpart when interface shapes themselves change: one component instance exposes immutable, statically typed legacy interfaces alongside newer ones, so callers compiled against old shapes stay type-safe without loading a second copy of the library.

**Stripe API versioning** demonstrates how to keep multi-version backward compatibility maintainable in code: rather than duplicating full implementations per version, older versions compose thin chained transformations (`v1 -> v2 -> v3`) over the latest implementation.

**Helix** pins tree-sitter grammars to exact commits as pure data — no linking, no signatures — confirming that pure data contributions do not share the constraints of linked code modules.

**OSGi** is the cautionary tale: combining a global registry with per-bundle ClassLoaders for multi-version coexistence produces the notorious "same class is not the same class" failure mode.

Taken together, this proposal combines VS Code's single-copy identity, Cargo `links`' named conflict rejection, COM and GLIBC's linker-bound static versioned contracts (with Stripe-style thin adapters when needed), and Cargo's additive feature unification — made safe for AI-authored code by keeping the TypeScript type surface as the single source of truth and enforcing every boundary through static checkers.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **Default policy for unmatched breaking contracts.** When an upstream plugin makes a breaking update and declares no compatibility for a consumer's recorded contract version, should the harness always refuse the consumer as `unsatisfied`, or allow an opt-in fallback to latest? Defaulting to refusal is safer against silent drift, and the exact ergonomics should be tuned in practice.
2. **Freeze replication unit.** Should `freeze installation` replicate strictly machine-to-machine (one lock pinning exact `PartitionFeature` hits such as `target` and `integrity`), or split into a Project-level logical lock (`name@version` + merged additive features) plus a per-machine materialized lock (`target` + `integrity`) so a frozen Project can replicate onto a machine with a different OS or architecture?
3. **In-place upgrades, uninstalls, and feature shrinkage.** To what granularity should active plugins swap versions in place, and when the last consumer of a dependency or an additive feature is removed, should the server keep the current installation intact or prompt to prune unused dependencies and features?
4. **Cost of splitting installations.** Whether "one installation per incompatible version set" remains practical if it moves from an escape hatch to routine usage will be seen in practice.

## Future possibilities
[future-possibilities]: #future-possibilities

- Showing the exact installed version, active features, source, and lock status directly on the plugins page.
- A fleet comparison table showing which version and lock revision each Machine runs, making cross-machine replication and installation splitting transparent.
- Catalog lineage conventions grouping `foo` and `foo2` as generations of one plugin when breaking changes ship under a new package name.
- Automated compatibility matrices generated by plugin-index CI from static reverse-dependency `checkIfaces` runs.

## Changes

### v2.0.0

- Added: four-layer model separating `plugin.version`, `plugin.dep.<pkg>.version`, `plugin.dep.iface`, and `freeze installation` (loose Project tables converging onto a formal server lock with `sha512` integrity for all materialized packages).
- Added: AI-friendly, zero-option `@Use()` contract binding (`gen-ifaces` stamps contract versions automatically from upstream `ifaces.json`, keeping bare `import type` side-effect-free), separated from npm `package.json#dependencies`, and aligned with [PRFC-0027](./PRFC-0027-plugin-features.md) ([PR #1957](https://github.com/Prism-Shadow/penguin-harness/pull/1957)) using `TargetFeature` as the canonical example.
- Added: COM/GLIBC-style static contract versioning (`<pkg>#<Export>@<contract>`) so foundational libraries can opt in to backward compatibility across breaking type changes and semantic drift from one installed copy while preserving static `checkIfaces` verification.
- Added: three-stage static checker architecture (local build/check including provider breaking-change guard and npm boundary checks, index CI reverse-dependency Crater checks and legacy contract behavioral tests, and pre-install upfront consent plus runtime cross-plugin `checkIfaces` and lock integrity verification).
- Added: `## Invariants` section following PRFC-0022, and GLIBC / COM / Stripe / Cargo feature-unification prior art.
- Updated: aligned background and configuration terminology with PRFC-0003 (`.project_config.toml` loose tables, `<root>/plugins/` prefix, and Index Server `ifaces.json` extraction), and focused unresolved questions on versioning and lock replication boundaries.

### v1.0.0

- Added: migrated into the main repository; the body takes the current version of the draft carried by design PR [#106](https://github.com/Prism-Shadow/penguin-harness-design/pull/106), identical to the source file.

# PRFC-0027 Plugin Features

[中文版](PRFC-0027-plugin-features.zh.md)

- Feature Name: `plugin-features`
- Start Date: 2026-11-29
- Related: [PRFC-0001](./PRFC-0001-module.md) (Module), [PRFC-0003](./PRFC-0003-plugin.md) (Plugin), [PRFC-0005](./PRFC-0005-plugin-versioning.md) (Plugin Versioning), [PRFC-0022](./PRFC-0022-rfc-invariant.md) (RFC Invariants)

## Summary

[summary]: #summary

This RFC defines a **set-theoretic typed feature system** and a **facade-plugin static conditional dependency expansion mechanism** for PenguinHarness plugins. The plugin index introduces no multi-artifact matrix and stays strictly single-artifact — one `name@version` maps to one tarball, preserving full symmetry with npm. Plugins statically declare two feature kinds across their module tree — composable **Additive Features** and explicitly namespaced **Partition Features** (such as standard target triples) — together with composable dependency declarations (`Deps`), projected into each package's `ifaces.json` at build time with zero code execution.

After verifying each tarball's digest, the Index Server extracts `icon.svg`, `README.md`, and `ifaces.json` and pins a `sha512` integrity hash for **every extracted asset** in `index.json`. The server fetches and verifies all extracted assets before use or presentation (the frontend never consumes unverified raw asset URLs directly). Before downloading any tarball, the installer resolves the full dependency closure statically for single-step user confirmation, and verifies after unpacking that the archive's `ifaces.json` matches the pre-consent digest. Separately, flat atomic market **`tags`** provide lightweight discovery filtering and cross-market conversion without acting as an install gate.

## Motivation

[motivation]: #motivation

As PenguinHarness plugins expand to ship cross-platform native binaries (such as in-process Git / gitoxide engines and desktop automation tooling) and heavy optional capabilities (such as OCR or GPU acceleration backends), four tensions emerge:

1. **Fat-package bloat vs. index-layer matrix complexity.** Bundling every platform's native binary into a single package inflates download sizes; conversely, introducing a multi-tarball artifact matrix per `name@version` inside the plugin index breaks symmetry with npm (one version, one tarball) and risks $2^N$ combinatorial explosion.
2. **Static auditability and single-consent installation.** Allowing plugin scripts to pull packages imperatively at runtime breaks PRFC-0003's zero-execution static contract model and violates the "zero silent downloads, single full confirmation" guarantee.
3. **Predictable behavior under a single copy per installation.** PenguinHarness loads at most one copy of any plugin package per installation. Permitting downstream plugins to request mutually exclusive variants or hard-bind execution backends creates irreconcilable in-process conflicts.
4. **Precise platform targets and evolving classifications.** Real native binaries on Linux distinguish `glibc` from `musl`, and deployments need composite predicates (such as `os:win32 && !env:cygwin`). The classification model must align with standard target triples while keeping a clean, evolvable, pathology-proof expression grammar.

Separating **Plugin Features** into its own RFC lets **PRFC-0005 (Plugin Versioning)** cite this specification directly (using `TargetFeature` as its canonical example) while focusing on version baselines, contract versioning, Server Lock, and upgrade governance.

## Guide-level explanation

[guide-level-explanation]: #guide-level-explanation

### Core mental model

1. **Any package with a `package.json` is a valid plugin; facades organize their own dependencies.**
   Any npm package carrying a valid `package.json` is a valid PenguinHarness plugin — a platform subpackage containing only a compiled `.node` binary is a valid plugin that simply registers no server modules, skills, or workbenches. (The sole illegality line is that **a package declaring or exporting server modules without a valid `ifaces.json` is illegal**, because the host cannot statically check its contract without executing code.)
   A plugin that splits heavy platform binaries or optional capabilities publishes as a lightweight **Facade plugin**, while its platform or capability payloads are ordinary independent packages. The host performs no implicit `redirect` magic: it expands `ifaces.json` statically and installs every required package into the data root's plugin prefix (`<root>/plugins/`), leaving the facade to consume them directly. Because platform subpackages live in `ifaces.json` rather than npm `optionalDependencies`, neither the facade nor its subpackages require runtime npm dependencies, enabling no-npm desktop installations out of the box.

2. **Two set-theoretic feature kinds.**
   - **Additive features (`AdditiveFeature`, powerset / union $\cup$)**: multiple features may be active simultaneously without mutual exclusion and never cause $2^N$ artifact blowup. Two roles exist:
     - `kind: "additive"`: additive capability surfaces (e.g., `ocr`) that downstream plugins may request implicitly through typed interfaces; build-time checks must prove structural backward compatibility.
     - `kind: "config"`: user- or machine-selected variants (e.g., `cpu`, `cuda`) decided strictly by configuration; general downstream plugins are forbidden from statically binding to them via feature imports.
   - **Partition classifiers (`PartitionFeature`, disjoint partition)**: declare a mandatory explicit namespace (e.g., `target`, `os`, `arch`, `libc`) with zero external dependencies, read-only evaluation, and machine-scoped caching; expressions always reference them as `ns:value`. **In Phase 1, only built-in host classifiers are allowed in dependency matrices.**

3. **Standard target triples first, short names as aliases.**
   The `target` classifier treats standard **target triples** as first-class values (such as `x86_64-unknown-linux-gnu`, `x86_64-unknown-linux-musl`, `aarch64-apple-darwin`, and `x86_64-pc-windows-msvc`), aligning directly with Rust / LLVM / NAPI-RS toolchains. Common short names are defined as convenience aliases to default triples:
   - `linux-x64` → `x86_64-unknown-linux-gnu`
   - `linux-arm64` → `aarch64-unknown-linux-gnu`
   - `darwin-arm64` → `aarch64-apple-darwin`
   - `win32-x64` → `x86_64-pc-windows-msvc`

4. **Integrity-pinned assets and zero two-stage install.**
   Trusted distribution channels are strictly `npm` and `github` (where a `github` channel must point to a `github.com` release artifact URL). After verifying the tarball `sha512`, the Index Server extracts `icon.svg`, `README.md`, and `ifaces.json` and publishes a `sha512` integrity pin for **each extracted asset** in `index.json`. The server fetches and verifies every extracted asset before use or presentation; the frontend never connects directly to unverified raw asset URLs. When a user initiates an install, the server fetches and verifies `ifaces.json`, resolves the full dependency closure against the target machine's partition classifiers and requested additive features, and presents one confirmation prompt; after unpacking each tarball, it verifies that the archive's `ifaces.json` matches the pre-consent digest.

---

### Conceptual examples

#### Example 1: Platform binary split (`TargetFeature`, canonical PRFC-0005 example)

A large plugin may compose multiple sub-modules, each declaring its own `Deps`; in the simple case, a single `Deps` declaration attaches directly to the plugin's module tree with no dummy `RootModule` wrapper:

```ts
@Component({
  depMatrix: [TargetFeature],
  deps: [
    {
      package: "@penguinharness/agent-state-gix-x86_64-unknown-linux-gnu@0.1.0",
      when: "target:x86_64-unknown-linux-gnu",
    },
    {
      package: "@penguinharness/agent-state-gix-x86_64-unknown-linux-musl@0.1.0",
      when: "target:x86_64-unknown-linux-musl",
    },
    {
      package: "@penguinharness/agent-state-gix-aarch64-apple-darwin@0.1.0",
      when: "target:aarch64-apple-darwin",
    },
    {
      package: "@penguinharness/agent-state-gix-x86_64-pc-windows-msvc@0.1.0",
      when: "target:x86_64-pc-windows-msvc",
    },
  ],
})
class AgentStateGixDeps implements Deps {}
```

Authors who do not distinguish `musl` may write the alias `when: "target:linux-x64"` (equivalent to `target:x86_64-unknown-linux-gnu`). Because this plugin exposes no user-selected features, the project's `.project_config.toml` stays minimal:

```toml
[plugins]
"@penguinharness/agent-state-gix" = "*"
```

#### Example 2: Additive capability surface and zero-argument `@Use()` inference

A provider declares `ocr` as a `kind: "additive"` feature associated with interface `VisionOcr`; a consumer writes **no `features` strings at all**, only a plain zero-argument `@Use()`:

```ts
import type { VisionOcr } from "@penguinharness/vision/ocr";

@Component()
export class DocReader {
  @Use() private readonly ocr!: VisionOcr;
}
```

The build step inspects the upstream `ifaces.json` and records the minimal required feature set (`features: ["ocr"]`) in the consumer's `ifaces.json`. Bare `import type` statements without `@Use()` produce zero dependency side effects. Code-less content plugins (such as pure Skills) declare `features: ["ocr"]` explicitly in `Deps`, validated at build time against the upstream `kind: "additive"` allowlist.

#### Example 3: User/machine-configured backends (no force-backend for general consumers)

Hardware or execution backends (such as `cpu` vs. `cuda`) are user/machine decisions and **must never** be exposed as `kind: "additive"` imports for general consumers:

- **Bad practice**: `import { GPUFeature } from "@example/reranker/gpu"` (hard-binds a general consumer to specific hardware and strips user/machine control).
- **Recommended practice**: general consumers call the unified interface with a runtime preference/fallback list (e.g., `reranker.run({ accelerators: [GPU, CPU] })`), while each installed `kind: "config"` backend registers into a shared provider slot. A plugin whose sole purpose is bound to one hardware stack (such as a CUDA profiler) instead `@Use()`s that backend's dedicated service interface directly rather than abusing `kind: "config"` feature imports.

Project configuration records only explicit user-chosen features and supports per-machine overrides:

```toml
[plugins]
"@example/reranker" = { version = "1.2.0", features = ["cpu"] }

[plugins.Xk3v9Qa_bT2mLp0z]
"@example/reranker" = { version = "1.2.0", features = ["cpu", "cuda"] }
```

#### Example 4: Market visibility and flat discovery tags

Platform subpackages are published as ordinary index entries with flat atomic tags:

```toml
tags = ["internal", "target:x86_64-unknown-linux-gnu"]
```

The default Market view hides `internal` entries and entries targeting other platforms; enabling the corresponding filter reveals them, and **`tags` never blocks installation**.

---

## Reference-level explanation

[reference-level-explanation]: #reference-level-explanation

### 1. Feature and dependency declaration contract

Plugins declare three categories of static metadata (pure literals or package-local symbol references, extractable with zero code execution), which the build tool projects into top-level fields (`features`, `depMatrix`, `deps`) of the package-root `ifaces.json`:

1. **Additive features (`AdditiveFeature`)**:
   - Classified as `kind: "additive"` or `kind: "config"`, with optional defaults and display titles.
   - Only `kind: "additive"` may own exported interfaces or optional modules, preventing execution backends from being exposed as downstream feature imports.
   - For every `kind: "additive"` feature `F`, build-time static checking must prove that enabling `F` preserves structural compatibility with the base interface surface (no removals or narrowing).
2. **Partition classifiers (`PartitionFeature`)**:
   - Must declare an explicit `namespace` (such as `target`, `os`, `arch`, `libc`) and optional static allowlists or safe validation patterns (used strictly for post-parse value checking).
   - Evaluation must be zero-dependency, read-only, and two-tier cached (host probe cache + `(ns, value)` boolean result cache).
   - In Phase 1, only core built-in classifiers may appear in `depMatrix`.
3. **Composable dependency declarations (`Deps`)**:
   - May be distributed across multiple sub-modules within a plugin's module tree and merged into top-level `depMatrix` and `deps` at build time.
   - Each dependency names a target package (exact `name@version` for lockstep subpackages, or aligned with PRFC-0005 version baselines for general plugin dependencies), an optional `when` condition (a single `FeatureExpr` string or an array shorthand joined by implicit `&&`), and optional upstream `features`.
   - Metadata-only role declarations do not require dummy wrapper modules or runtime side effects.

---

### 2. `FeatureExpr` grammar, parser isolation, and anti-pathology rules

Expression parsing and evaluation rules are identical across the build tool, Index Server, and installer.

#### 2.1 Strict two-stage pipeline

- **Stage 1 (globally fixed lexing and LL(1) parsing)**: turns input text into an expression tree. **Lexing and grammar are never controlled by any classifier's allowlist or validation pattern.**
- **Stage 2 (post-parse namespace validation)**: verifies that each `ns:value` namespace is declared in `depMatrix`, then checks the lexically clean `value` against that classifier (including normalizing aliases such as `linux-x64` to their canonical target triple).

#### 2.2 Lexical isolation

Operator characters `{ &, |, !, (, ), : }` and whitespace are strictly forbidden in all namespaces, values, and identifiers:

| Token   | Pattern                       | Additional constraints                                           |
| ------- | ----------------------------- | ---------------------------------------------------------------- |
| `NS`    | `^[a-z][a-z0-9-]{0,31}$`      | Cannot collide with reserved words                               |
| `VALUE` | `^[a-z0-9][a-z0-9._-]{0,63}$` | Never contains `&`, `\|`, `!`, `(`, `)`, `:`, or whitespace      |
| `IDENT` | `^[a-z][a-z0-9-]{0,63}$`      | Reserved words `and`, `or`, `not`, `true`, `false` are forbidden |

#### 2.3 Formal grammar (LL(1), zero backtracking, $O(n)$ time)

```ebnf
expr     := or_expr EOF
or_expr  := and_expr ( "||" and_expr )*
and_expr := unary ( "&&" unary )*
unary    := "!" primary              (* forbids !!x stacked negation *)
          | primary
primary  := "(" or_expr ")"
          | atom
atom     := NS ":" VALUE             (* PartitionFeature, explicit namespace mandatory *)
          | IDENT                    (* package-local AdditiveFeature *)
```

- **Precedence (highest to lowest)**: `()` > `!` > `&&` > `||`.
- **Rejected pathological inputs**: single-character or malformed operators (`&`, `|`, `&!`, `!|`), stacked negation (`!!cuda`), malformed colons (`a:b:c`, `:linux`, `target:`, `target: linux`), empty or dangling forms (`""`, `()`, `a &&`, `a b`), English logic words (`a and b`, `not a`), and comparison or glob operators (`>=`, `==`, `*`, `?`).
- **Resource caps and pattern guardrails**: max 256 characters, max 32 nodes, max nesting depth 8; any classifier validation pattern must be safe against catastrophic backtracking and must never match operator or whitespace characters.

#### 2.4 Canonical output and evaluation semantics

- After validation, each `when` expression (including array shorthand) is serialized in canonical form into `ifaces.json`.
- **Short-circuiting**: `&&` and `||` short-circuit so skipped branches perform no host probing.
- **Unknown namespace degrades to `false`**: if an older host does not recognize a newer namespace such as `env`, `env:cygwin` evaluates to `false` rather than throwing, allowing `os:win32 && !env:cygwin` to degrade gracefully to the default Windows payload.

---

### 3. Index asset extraction, integrity pinning, and Market `tags`

#### 3.1 Channel trust boundary and all-asset integrity pinning

- Trusted distribution channels are strictly `npm` and `github`, where a `github` channel must be an HTTPS release artifact URL hosted on `github.com` (loopback HTTP is restricted to controlled local development/testing).
- After verifying the tarball's `sha512`, the index build caches extracted package-root assets — `icon.svg`, `README.md`, and `ifaces.json` — keyed by tarball content integrity (omitting absent files without skipping `ifaces.json` or re-downloading packages that lack an icon or README).
- Each `index.json` row omits inline asset bodies but must publish both the URL and a **`sha512` integrity pin for every present extracted asset** (`iconIntegrity`, `readmeIntegrity`, `ifacesIntegrity`).
- **Server-side verification rule**: the server fetches and verifies all extracted assets against their integrity pins before use or presentation; the frontend must never load or trust unverified raw asset URLs directly.
- **Dual `ifaces.json` verification**: before dependency expansion and user consent, the installer verifies the fetched `ifaces.json` against `ifacesIntegrity`; after downloading and unpacking the tarball, it verifies that the archive's `ifaces.json` still matches the same `ifacesIntegrity`, removing the package and aborting on any mismatch.

#### 3.2 Flat Market `tags` and external market conversion

- Index manifests and `index.json` add an optional flat atomic string array `tags` (separate from search `keywords`), allowing only closed system visibility tags (such as `"internal"`) and flat `ns:value` atoms (such as `target:x86_64-unknown-linux-gnu`, `os:linux`). **Boolean operators are forbidden in `tags`.**
- `tags` controls only default Market filtering and cross-market conversion and never blocks installation.
- Cross-market mapping: single-valued npm `os` / `cpu` / `libc` fields map directly to atomic tags; npm dist-tag interoperability uses a lossless first-`.` ↔ `:` bijection (since `NS` forbids `.`); GitHub topics map via known namespace prefixes.

---

### 4. Uniform installation, configuration, fleet sync, and PRFC-0005 contract

1. **Valid plugin admission and single installation prefix**:
   - Any package with a valid `package.json` is a valid plugin — pure native binary or library subpackages are admitted without special exemptions; only packages declaring runtime modules without a valid `ifaces.json` are illegal.
   - Every running plugin (including pre-bundled packages once enabled) installs into the unified data-root plugin prefix (`<root>/plugins/`) before running, ensuring facades and their conditional subpackages share one module-resolution root and install cleanly without npm.
   - Subpackages that register no runtime modules remain in the plugin prefix without being added to `.project_config.toml` `[plugins]`.
2. **Project configuration and multi-machine sync**:
   - `.project_config.toml` records only explicit user-chosen features (never partition classifier values and never auto-expanded subpackages), distinguishing requirement tables from per-machine tables.
   - Fleet synchronization propagates only user-selected features; each machine evaluates its own host classifiers locally to expand and install its matching subpackages.
3. **Single confirmation and anti-silent-escalation**:
   - The confirmation UI remains a flat list; when installing plugin `A` requires enabling a new feature on an already-installed upstream plugin `B`, both `B`'s feature escalation and any newly required packages appear in the same confirmation prompt with attribution.
4. **PRFC-0005 coordination (Server Lock and garbage collection)**:
   - Server Lock (`freeze installation`) records each machine's final unified feature set, matched partition values, and exact versions, tarball `sha512` digests, and `ifacesIntegrity` pins for every installed facade and subpackage.
   - Uninstalling a facade or changing `config` features recomputes the static expansion closure across all projects and removes unreferenced subpackages; switching features at the same version must not be skipped by an unchanged-version shortcut.

---

## Invariants

[invariants]: #invariants

### Index Single-Artifact Symmetry

> Every package version row in the plugin index corresponds to exactly one archive artifact and carries no multi-artifact feature matrix.

Platform and capability payload splits are modeled as independent packages referenced by facade plugins in their static interface tables, while the index maintains only the single archive and its extracted metadata assets. Breaking this invariant destroys parity with npm and forces index merging, channel selection, and asset caching into multi-variant complexity.

### Additive Feature Unification

> Every additive feature that may be requested by downstream plugins must compose purely under set union and preserve structural compatibility with the base interface surface.

Because a single harness process hosts one active copy of each plugin package, downstream feature requirements must unify by set union and be statically proven backward-compatible at build time. Allowing destructive or mutually exclusive downstream features would cause unresolvable conflicts across co-installed plugins.

### No Force Backend via Feature Import

> Hardware and execution backends (such as GPU, CUDA, or CPU) must be modeled strictly as user/machine configuration features and may never be exported as downstream feature imports.

General downstream consumers declare runtime preference and fallback order against a unified interface rather than statically binding a hardware backend (genuinely hardware-exclusive tools instead depend directly on that backend's dedicated service interface). Breaking this invariant strips operators and machines of deployment control and destroys cross-machine portability.

### Integrity-Pinned Assets and Single-Consent Resolution

> Every extracted index asset (icon, documentation, and static interface table) must carry an integrity digest verified by the server, and frontends must never consume unverified raw asset URLs directly; all feature-driven package expansions and upstream feature escalations must be resolved statically before downloading any archive, confirmed in one prompt, and verified against the unpacked package's own interface table.

All-asset integrity pinning and dual verification close pre-consent and presentation tampering by untrusted mirrors while eliminating two-stage installation and silent escalation. Breaking this invariant undermines the installation trust boundary.

### Parser Isolation from Feature Patterns

> Feature expression lexing and LL(1) parsing are globally fixed, strictly disjoint from operator characters in all identifiers and values, and never controlled by any host classifier's validation pattern or allowlist.

The globally fixed parser always produces a validated expression tree first; each classifier performs only post-parse value validation and alias normalization. Breaking this invariant lets plugin patterns corrupt parser behavior or introduce regular-expression backtracking and grammar ambiguities.

### Discovery Filter, Never Install Gate

> Flat atomic discovery tags in the plugin index control only default Market visibility filtering and external market conversion, and never block package installation.

Hard installation eligibility belongs solely to the package's own platform constraints and static interface checks. Treating discovery tags as an install gate would turn presentation metadata into a second, drifting source of installation truth.

### Valid Package Admission and Static Module Contract

> Any package carrying a valid package manifest is a valid plugin and is never rejected for registering no runtime modules or content contributions; however, any plugin declaring runtime modules must ship a valid static interface table.

Pure native binary and library subpackages fit naturally into the same installation model without artificial dummy modules, while preserving the guarantee that no module code executes without static contract verification.

---

## Drawbacks

[drawbacks]: #drawbacks

1. **Multi-package publishing overhead.** Heavy plugins that opt into platform or capability splitting must build, sign, and list multiple packages per release (mitigated by release automation; small packages need not split).
2. **Phase 1 classifier ceiling.** Restricting dependency matrices to built-in host classifiers initially means exotic environments rely on `config` overrides or runtime guidance until a built-in classifier is added.
3. **Build-time upstream presence.** Automatic inference of downstream `kind: "additive"` features requires the upstream package's `ifaces.json` to be readable during development.

---

## Rationale and alternatives

[rationale-and-alternatives]: #rationale-and-alternatives

- **Alternative 1: Multi-artifact matrices in the plugin index.** Rejected because it breaks 1:1 parity with npm and risks combinatorial explosion.
- **Alternative 2: Two-stage installation (install facade, then prompt again for subpackages).** Rejected because it degrades consent UX; extracting and integrity-pinning `ifaces.json` in the index enables single-pass resolution.
- **Alternative 3: Host-level `redirect` magic.** Rejected to avoid hidden loader behavior; explicit facade composition is easier to reason about and debug.
- **Alternative 4: Allowing full boolean expressions inside Market `tags`.** Rejected because external market converters would become brittle; keeping expressions in `ifaces.json` and flat atoms in `tags` preserves a clean separation.
- **Alternative 5: Non-standard platform short names as the sole target format.** Rejected because Linux native binaries must distinguish `glibc` from `musl`; treating standard target triples as first-class with short names as aliases gives both precision and ergonomics.

---

## Prior art

[prior-art]: #prior-art

- **Cargo Features & `cfg(...)`**: established feature unification and declarative platform predicates; this RFC enforces build-time structural additivity and separates user/machine configuration variants from downstream-requestable capabilities.
- **`esbuild` / `swc` / `rollup` facade + platform subpackages**: proved the ergonomics of lightweight facades paired with per-target native packages, adapted here without npm `optionalDependencies` so no-npm desktop installations and single-step consent work uniformly.
- **Rust / LLVM Target Triples**: provide an unambiguous industry standard across OS, architecture, and C runtime ABI.

---

## Unresolved questions

[unresolved-questions]: #unresolved-questions

1. **Same-version shorthand in `Deps`**: for lockstep-released subpackages, should source declarations allow omitting the version so the build tool fills the current package's version into `ifaces.json`?
2. **Booting subpackages that declare runtime modules**: when a facade's conditional dependency points to another package that also declares runtime modules, should the host boot it automatically or leave the facade to compose it explicitly?
3. **Trust model for future third-party `PartitionFeature` classifiers**: beyond Phase 1, what signing, allowlist, or pre-confirmation gate should govern running non-built-in host classifiers?

---

## Future possibilities

[future-possibilities]: #future-possibilities

- **Index Server precomputed query endpoints**: beyond serving integrity-pinned `ifaces.json` assets, an Index Server may pre-index dependency and feature graphs to return full closures in one request.
- **Trusted external host classifier ecosystem**: extending dependency matrices beyond built-in classifiers without altering `FeatureExpr` grammar or `ifaces.json` contracts.
- **Unifying default sandbox selection**: existing OS-based sandbox defaults can gradually align with the same host classifier vocabulary.

---

## Changes

### v1.0.0

- Initial version (renumbered to `PRFC-0027`, distilled to concepts, grammar, protocol contracts, and invariants; establishes standard target triples with aliases, all-extracted-asset integrity pinning, and valid-package admission).

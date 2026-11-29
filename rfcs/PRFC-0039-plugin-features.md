# PRFC-0039 Plugin Features

[中文版](PRFC-0039-plugin-features.zh.md)

- Feature Name: `plugin-features`
- Start Date: 2026-11-29
- Related: PRFC-0001 (Module), PRFC-0003 (Plugin), PRFC-0005 (Plugin Versioning), PRFC-0010 (Plugin Machine Parity), PRFC-0022 (RFC Invariants)

## Summary

[summary]: #summary

This RFC defines a **set-theoretic typed feature system** and a **facade-plugin static dependency expansion mechanism** for PenguinHarness plugins. The plugin index (`index.json` and `manifest.toml`) stays strictly single-artifact — one `name@version` maps to one tarball, preserving full symmetry with npm. Plugins statically declare two set-theoretic feature kinds via `@Component` / `@Module` — composable **`AdditiveFeature`** sets and explicitly namespaced **`PartitionFeature`** classifiers (such as `target` and `os`) — together with **`Deps`** components carrying an optional `depMatrix`. `penguin-gen-ifaces` projects these declarations into each package's `ifaces.json` without executing plugin code. The Index Server extracts and serves `ifaces.json` alongside `icon.svg` and `README.md` upon publication, allowing the installer to resolve the full dependency closure statically before downloading any tarball and present a single confirmation Dock with no two-stage install. Separately, flat atomic market **`tags`** (such as `internal` and `target:linux-x64`) provide lightweight discovery filtering and trivial cross-market conversion (for example npm-to-penguin) without acting as an install gate.

## Motivation

[motivation]: #motivation

As PenguinHarness plugins grow to ship cross-platform native binaries (such as dugite in `@penguinharness/agent-state-git` and `agent-desktop` in `@penguinharness/computer-use`) and heavy optional capabilities (such as OCR or GPU acceleration backends), four tensions emerge:

1. **Fat-package bloat vs. index-layer matrix complexity.** Bundling every platform's native binary into one package inflates download sizes; conversely, introducing a multi-tarball artifact matrix per `name@version` inside `index.json` / `manifest.toml` breaks symmetry with npm (one version, one tarball), forces channel-precedence reversals, and risks $2^N$ combinatorial tarball explosion.
2. **Static auditability and single-consent installation.** Letting plugin scripts imperatively call `requestInstall()` at runtime to pull feature payloads breaks PRFC-0003's zero-execution static contract model and violates the unified Dock's "zero silent downloads, single full confirmation" guarantee.
3. **Predictable multi-implementation behavior within a single process.** Allowing downstream plugins to request mutually exclusive build variants — or allowing one `@Component` to silently swap implementations via ad-hoc dynamic `import()` branches — causes irreconcilable conflicts and unpredictable behavior in a single-process, single-copy module tree.
4. **Complex and evolving platform classifications.** Real deployments need composite predicates such as `os:posix`, `env:cygwin`, and `os:win32 && !env:cygwin`, as well as future host classifications unknown today, without descending into a Turing-complete DSL, pathological parsers, or pre-install execution of untrusted probe scripts.

Separating **Plugin Features** into its own RFC lets **PRFC-0005 (Plugin Versioning)** cite this specification directly — using `TargetFeature` as its canonical cross-reference example — while staying focused on version resolution, lock/freeze semantics, and upgrade governance.

## Guide-level explanation

[guide-level-explanation]: #guide-level-explanation

### Core mental model

1. **Facade plugins organize their own modules; there is no magic host redirect.**
   A plugin that splits heavy platform binaries or optional capabilities ships as a lightweight **Facade plugin** (e.g., `@penguinharness/agent-state-git`), while its platform or capability payloads are ordinary independent packages (e.g., `@penguinharness/agent-state-git-linux-x64`). The host loader performs no implicit `redirect` magic: it resolves and installs the declared dependency packages from `ifaces.json`, and the facade plugin organizes and consumes those modules or packages itself.
2. **Two set-theoretic feature kinds.**
   - **`AdditiveFeature` (powerset / join under union $\cup$)**: multiple features may be active simultaneously without mutual exclusion and never enter `depMatrix`, preventing $2^N$ artifact blowup. Two sub-kinds exist:
     - `kind: "additive"`: additive code/capability surfaces (e.g., `ocr`) that downstream plugins may request implicitly via typed interface imports; backward compatibility is proven statically at build time.
     - `kind: "config"`: user- or machine-selected variants (e.g., `cpu`, `cuda`) decided solely by configuration; downstream plugins are forbidden from statically binding to them.
   - **`PartitionFeature` (disjoint partition / host classifier)**: declares a mandatory explicit `namespace` (e.g., `target`, `os`) and implements a zero-dependency, read-only, machine-cacheable `check(ctx, name)`. Expressions must reference it with an explicit namespace (`target:linux-x64`, `os:linux`). **In Phase 1, only built-in `PartitionFeature` classifiers are permitted in `depMatrix`.**
3. **Single-pass static expansion, integrity-pinned consent, and zero two-stage install.**
   When a package is submitted to the plugin index, the Index Server verifies its tarball `sha512`, extracts `icon.svg`, `README.md`, and **`ifaces.json`**, and publishes **`ifacesIntegrity` (`sha512-...`)** beside the `ifaces` URL in `index.json`. Before downloading any tarball, the client fetches and integrity-verifies the lightweight `ifaces.json`, resolves the full transitive package closure against the target machine's `PartitionFeature` values and requested `AdditiveFeature` set, and opens one confirmation Dock listing every package to install; after unpacking each tarball, the installer verifies that `package/ifaces.json` still matches the pinned `ifacesIntegrity`, closing pre-consent mirror tampering without two-stage installation. Because platform subpackages move out of npm `optionalDependencies` into `ifaces.json#deps`, both facade and backing packages carry zero npm dependencies and work directly with PenguinHarness's no-npm desktop installer (`direct-install`).

---

### Examples

#### Example 1: Platform binary split (`TargetFeature`, canonical PRFC-0005 example)

`@penguinharness/agent-state-gix` (and similar native-binary plugins) splits per-platform compiled `.node` / native binaries into separate internal packages expanded via the built-in `TargetFeature`. Because dynamically linked Linux native addons distinguish `gnu` (glibc) from `musl`, `TargetFeature` supports 3-part Linux targets (`linux-x64-gnu` / `linux-x64-musl`) alongside 2-part non-Linux targets (`darwin-arm64` / `win32-x64`):

```ts
import {
  Component,
  TargetFeature,
  definePlugin,
  type Deps,
} from "@prismshadow/penguin-core/plugin";

@Component({
  depMatrix: [TargetFeature],
  deps: [
    { package: "@penguinharness/agent-state-gix-linux-x64-gnu@0.1.0", when: "target:linux-x64-gnu" },
    { package: "@penguinharness/agent-state-gix-linux-x64-musl@0.1.0", when: "target:linux-x64-musl" },
    { package: "@penguinharness/agent-state-gix-darwin-arm64@0.1.0", when: "target:darwin-arm64" },
    { package: "@penguinharness/agent-state-gix-win32-x64@0.1.0", when: "target:win32-x64" },
  ],
})
class AgentStateGixDeps implements Deps {}

export default definePlugin({
  modules: [AgentStateGix, AgentStateGixDeps],
});
```

`Deps` is a build-time metadata role declaration and needs no dummy `RootModule` wrapper; `penguin-gen-ifaces` projects it into top-level `depMatrix` / `deps` fields without requiring runtime instantiation of an empty component.

Because this plugin exposes no user-selected features, `.project_config.toml` stays unchanged:

```toml
[plugins]
"@penguinharness/agent-state-gix" = "*"
```

#### Example 2: Additive capability surface and zero-argument `@Use()` (Interface-per-Feature)

Provider `@penguinharness/vision` exposes its additive `ocr` capability as a dedicated named interface `VisionOcr` (subpath `@penguinharness/vision/ocr`):

```ts
// Provider: @penguinharness/vision/src/index.ts
@Component({
  features: {
    ocr: { kind: "additive", title: "OCR", ifaces: [VisionOcr] },
  },
})
class VisionCapabilities implements AdditiveFeature {}

@Component({
  depMatrix: [TargetFeature],
  features: [VisionCapabilities],
  deps: [
    { package: "@penguinharness/vision-ocr-linux-x64@1.0.0", when: "ocr && target:linux-x64" },
    {
      package: "@penguinharness/vision-ocr-darwin-arm64@1.0.0",
      when: "ocr && target:darwin-arm64",
    },
  ],
})
class VisionDeps implements Deps {}
```

Consumer `@example/doc-reader` writes **no `features` strings at all** (listing `@penguinharness/vision` under `devDependencies` during development):

```ts
// Consumer: @example/doc-reader/src/index.ts
import { Component, Use, definePlugin } from "@prismshadow/penguin-core/plugin";
import type { VisionOcr } from "@penguinharness/vision/ocr";

@Component()
export class DocReader {
  @Use() private readonly ocr!: VisionOcr;
}

export default definePlugin({ modules: [DocReader] });
```

`tsc` catches typos and missing interfaces at compile time; `penguin-gen-ifaces` inspects the upstream `ifaces.json` and emits the minimal feature requirement into the consumer's `ifaces.json`:

```json
"deps": [{ "package": "@penguinharness/vision@1.0.0", "features": ["ocr"] }]
```

_(Code-less content plugins such as pure Skills declare `{ package: "@penguinharness/vision@1.0.0", features: ["ocr"] }` explicitly in their `Deps` component, validated at build time against the upstream `kind: "additive"` allowlist.)_

#### Example 3: User/machine-configured backends and composite classifications (no force-backend)

Hardware or execution backends (such as `cpu` vs. `cuda`) are user/machine decisions and **must never** be exposed as `kind: "additive"` interface imports:

- **Bad practice**: `import { GPUFeature } from "@example/reranker/gpu"` (hard-binds a general consumer to specific hardware and strips machine/user control).
- **Recommended practice**: general consumers call the unified interface with a runtime preference/fallback list — e.g. `reranker.run({ accelerators: [GPU, CPU] })` — while the facade registers each installed `kind: "config"` backend into a shared provider slot. A plugin whose sole purpose is bound to one specific hardware stack (such as a CUDA profiler) should instead `@Use()` that backend's dedicated service interface directly rather than abusing `kind: "config"` feature imports.

```ts
@Component({
  features: {
    cpu: { kind: "config", default: true, title: "CPU" },
    cuda: { kind: "config", title: "CUDA (NVIDIA GPU)" },
  },
})
class ComputeRuntimeFeature implements AdditiveFeature {}

@Component({
  depMatrix: [OsFeature, EnvFeature],
  features: [ComputeRuntimeFeature],
  deps: [
    // cpu and cuda are additive and free to coexist without entering depMatrix
    { package: "@example/reranker-cpu@1.2.0", when: "cpu" },
    { package: "@example/reranker-cuda-posix@1.2.0", when: "cuda && os:posix" },
    { package: "@example/reranker-cuda-cygwin@1.2.0", when: "cuda && env:cygwin" },
    { package: "@example/reranker-cuda-win32@1.2.0", when: "cuda && os:win32 && !env:cygwin" },
  ],
})
class RerankerDeps implements Deps {}
```

User configuration records only user-chosen features and supports per-machine overrides:

```toml
[plugins]
"@example/reranker" = { version = "1.2.0", features = ["cpu"] }

[plugins.Xk3v9Qa_bT2mLp0z]
"@example/reranker" = { version = "1.2.0", features = ["cpu", "cuda"] }
```

#### Example 4: Market discovery filtering with flat `tags`

Internal backing packages such as `@penguinharness/agent-state-git-linux-x64` are published to the index as ordinary entries carrying flat atomic tags in `manifest.toml`:

```toml
tags = ["internal", "target:linux-x64"]
```

The default Market view filters out `internal` entries and platform-mismatched entries; selecting `internal` or a platform tag in the Tag Filter reveals them, and **`tags` never blocks installation**.

---

## Reference-level explanation

[reference-level-explanation]: #reference-level-explanation

### 1. Type system and `@Component` declarations

`@prismshadow/penguin-core/plugin` defines three static role interfaces whose decorator metadata must be pure literals or package-local symbol references so `penguin-gen-ifaces` can project them without executing plugin code:

#### 1.1 `AdditiveFeature`

```ts
export interface AdditiveFeatureEntry {
  readonly kind: "additive" | "config";
  readonly default?: boolean;
  readonly title?: string;
  readonly titleZh?: string;
  /** Allowed only when kind === "additive": named interface classes or optional module classes owned by this feature. */
  readonly ifaces?: readonly IfaceClass[];
  readonly modules?: readonly ModuleClass[];
}
```

- **Compile-time type gate**: `kind: "config"` entries omit `ifaces` at the TypeScript type level, preventing execution backends from being exported via Interface-per-Feature.
- **Machine-checked additivity**: for every `kind: "additive"` feature `F`, the build-time checker runs `checkIfaces` to verify that every interface surface present under `Base + F` remains structurally assignable to `Base`.

#### 1.2 `PartitionFeature`

```ts
export interface PartitionFeatureMeta {
  /** Mandatory explicit namespace obeying NS lexical rules (e.g. "target", "os", "env"). */
  readonly namespace: string;
  /** Optional static value allowlist for build-time validation without executing code. */
  readonly values?: readonly string[];
  /** Optional safe regex used strictly for post-parse value checking; never influences FeatureExpr parsing. */
  readonly pattern?: string;
}

export interface PartitionProbeCtx {
  /** Machine-scoped read-only cache slot to avoid repeated host probing. */
  cached<T>(key: string, compute: () => T): T;
}

export interface PartitionFeature {
  /** Zero-dependency, read-only, cache-safe host predicate. */
  check(ctx: PartitionProbeCtx, name: string): boolean | Promise<boolean>;
}
```

- **Phase 1 restriction**: `depMatrix` accepts only built-in `PartitionFeature` components shipped by `@prismshadow/penguin-core` (such as `TargetFeature` with `namespace: "target"` supporting both 2-part targets `darwin-arm64` / `win32-x64` / `linux-x64` and 3-part Linux libc targets `linux-x64-gnu` / `linux-x64-musl` bridged with npm `package.json#libc` `"glibc"` / `"musl"`, `OsFeature`, `ArchFeature`, `LibcFeature`, and future built-ins such as `EnvFeature`).
- **Two-tier caching**: classifiers cache underlying probes via `ctx.cached(...)` (such as host triple or zero-subprocess glibc detection via `process.report.getReport()`); the evaluator additionally memoizes `(ns, name)` boolean outcomes per host/session.

#### 1.3 `Deps`

```ts
export interface DepEntry {
  /** Package name, optionally pinned to an exact version ("name@version") for lockstep subpackages; unversioned entries coordinate with PRFC-0005 version baselines. */
  readonly package: string;
  /** Optional FeatureExpr string, or an array of FeatureExpr strings joined by implicit &&; absent means unconditional. */
  readonly when?: string | readonly string[];
  /** Optional upstream additive features (explicitly written by content-only plugins; inferred by gen-ifaces for code plugins). */
  readonly features?: readonly string[];
}

export interface DepsMeta {
  /** PartitionFeature classifiers allowed in `when`; duplicate namespaces are rejected. */
  readonly depMatrix?: readonly ModuleClass[];
  /** Package-local AdditiveFeature classes referenced in `when`. */
  readonly features?: readonly ModuleClass[];
  readonly deps: readonly DepEntry[];
}
```

A `Deps` component with no `depMatrix` declares purely additive or unconditional dependencies. A `Deps` component with `depMatrix` restricts all namespaced atoms in `when` to the declared classifier namespaces. Pure metadata role declarations (classes implementing only `Deps` or `AdditiveFeature` with no runtime behavior) are projected by `penguin-gen-ifaces` into top-level `features` / `depMatrix` / `deps` fields and should not require runtime instantiation or dummy `RootModule` wrappers.

---

### 2. `FeatureExpr` grammar, parser, and anti-pathology rules

`parseFeatureExpr` and `evalFeatureExpr` live in `@prismshadow/penguin-core` and are shared by `gen-ifaces`, the Index Server, and the server installer.

#### 2.1 Strict two-stage pipeline

- **Stage 1 (`parseFeatureExpr` — globally fixed, plugin-independent)**: a single hand-written lexer and LL(1) recursive-descent parser turns input text into a `FeatureExpr` AST. **`FeatureExpr` lexing and parsing are never controlled by any `PartitionFeature` `pattern`.**
- **Stage 2 (post-parse semantic `check`)**: for each `{ op: "partition", ns, value }` node in the parsed AST, the checker verifies that `ns` is declared in `depMatrix` and then validates the already lexically clean `value` against that classifier's `values` or `pattern`.

#### 2.2 Lexical isolation

Expression operator characters `{ &, |, !, (, ), : }` and whitespace are strictly disjoint from all identifier and value character sets:

| Token   | Regex                         | Additional constraints                                           |
| ------- | ----------------------------- | ---------------------------------------------------------------- |
| `NS`    | `^[a-z][a-z0-9-]{0,31}$`      | Cannot collide with reserved words                               |
| `VALUE` | `^[a-z0-9][a-z0-9._-]{0,63}$` | Never contains `&`, `\|`, `!`, `(`, `)`, `:`, or whitespace      |
| `IDENT` | `^[a-z][a-z0-9-]{0,63}$`      | Reserved words `and`, `or`, `not`, `true`, `false` are forbidden |

#### 2.3 Formal grammar (LL(1), zero backtracking, $O(n)$ time)

```ebnf
expr     := or_expr EOF
or_expr  := and_expr ( "||" and_expr )*
and_expr := unary ( "&&" unary )*
unary    := "!" primary              (* forbids !!x / !!!x at the grammar level *)
          | primary
primary  := "(" or_expr ")"
          | atom
atom     := NS ":" VALUE             (* PartitionFeature, explicit namespace mandatory *)
          | IDENT                    (* package-local AdditiveFeature *)
```

- **Precedence (highest to lowest)**: `()` > `!` > `&&` > `||`.
- **Explicitly rejected pathological inputs** (all fail with column-accurate diagnostics):
  - Single-character or malformed operators: `&`, `|`, `&!`, `|!`, `!&`, `!|`;
  - Double or stacked negation: `!!cuda`, `!!!os:linux`;
  - Malformed colons: `a:b:c`, `:linux`, `target:`, `target: linux`;
  - Empty or dangling forms: `""`, `()`, `a &&`, `&& a`, `a || && b`, `a!`, `a b`;
  - English keyword misuse: `a and b`, `not a` (rejected via reserved-word check with a hint to use `&&` / `||` / `!`);
  - Comparison or glob operators: `>=`, `==`, `*`, `?`;
  - Resource caps: max length 256 characters, max 32 AST nodes, max nesting depth 8.
- **`PartitionFeature.pattern` guardrails**: any declared `pattern` must pass safe-regex validation (no catastrophic backtracking / ReDoS) and must not contain or match `&`, `!`, `|`, `(`, `)`, `:`, or whitespace.

#### 2.4 AST and canonical `ifaces.json` output

```ts
export type FeatureExpr =
  | { op: "and"; args: readonly FeatureExpr[] }
  | { op: "or"; args: readonly FeatureExpr[] }
  | { op: "not"; arg: FeatureExpr }
  | { op: "partition"; ns: string; value: string }
  | { op: "additive"; name: string };
```

After build-time validation, `gen-ifaces` emits canonicalized `when` strings into `ifaces.json`:

```json
{
  "hash": "...",
  "ifaces": {},
  "types": {},
  "modules": {},
  "plugin": { "modules": ["Reranker", "RootModule"], "replaces": [] },
  "features": {
    "cpu": { "kind": "config", "default": true, "title": "CPU" },
    "cuda": { "kind": "config", "title": "CUDA (NVIDIA GPU)" }
  },
  "depMatrix": ["os", "env"],
  "deps": [
    { "package": "@example/reranker-cpu@1.2.0", "when": "cpu" },
    { "package": "@example/reranker-cuda-posix@1.2.0", "when": "cuda && os:posix" },
    { "package": "@example/reranker-cuda-cygwin@1.2.0", "when": "cuda && env:cygwin" },
    { "package": "@example/reranker-cuda-win32@1.2.0", "when": "cuda && os:win32 && !env:cygwin" }
  ]
}
```

#### 2.5 Evaluation semantics

- **Short-circuiting**: `&&` and `||` short-circuit so skipped branches never call `PartitionFeature.check()`.
- **Unknown `namespace` degrades safely to `false`**: if an older harness does not yet recognize a new namespace such as `env`, `env:cygwin` evaluates to `false` without throwing. Consequently, `os:win32 && !env:cygwin` evaluates to `true && !false = true`, degrading gracefully to the standard Windows MSVC payload.

---

### 3. Index Server extraction and flat market `tags`

#### 3.1 `ifaces.json` extraction and dual integrity pinning

- `penguin-harness-plugins` (`src/assets.ts`) extends its extracted package-root assets from `["icon.svg", "README.md"]` to `["icon.svg", "README.md", "ifaces.json"]`, keying the asset cache by tarball content `integrity` (not merely `name/version`) so caches never collide and backing packages without icons or READMEs are never skipped or re-downloaded.
- After extraction, the Index Server hashes the extracted `ifaces.json` bytes into **`ifacesIntegrity` (`sha512-...`)** and attaches only the lightweight `ifaces` URL and `ifacesIntegrity` to each `index.json` row (never inlining `ifaces.json` bodies into `index.json`).
- **Pre-consent and post-unpack verification**: before expanding dependencies or showing the confirmation Dock, the client must verify the fetched `ifaces.json` bytes against `ifacesIntegrity` (preventing a mirror or MITM from forging `deps` before consent). After downloading and unpacking the tarball, the installer must verify that `package/ifaces.json` inside the archive still matches the same `ifacesIntegrity`, rejecting and removing the package on any mismatch.
- A dedicated Index Server may additionally pre-index extracted `ifaces.json` files to accelerate dependency and feature resolution queries prior to download, eliminating any need for two-stage installation.

#### 3.2 Market `tags` and external market converters

- `manifest.toml` and `IndexDocumentEntry` add an optional flat atomic string array `tags?: string[]` (separate from free-form search `keywords`):
  - Allowed items are restricted to **closed system visibility tags** (maintained in `vocabulary.ts`, initially `"internal"`) and **flat atomic `ns:value` tags** (e.g., `os:linux`, `arch:x64`, `libc:musl`, `target:linux-x64`).
  - **Boolean `FeatureExpr` syntax (`&&`, `||`, `!`, `()`) is forbidden in `tags`** so external market converters stay trivial and UI filters remain clean.
- **Strict scope**: `tags` is **solely a Market discovery filter, never an install gate**. Installing a package revealed via Tag Filter, named explicitly by the user, or expanded from `ifaces.json#deps` is never refused because of `tags`.
- **Default Market visibility**:
  - Entries tagged `internal` are hidden by default and shown when the `internal` filter is enabled.
  - Entries tagged with platform `ns:value` atoms are evaluated against the viewed machine's `PartitionFeature`s; non-matching entries are hidden by default and shown when filtering explicitly by that tag or disabling the platform filter.
- **Cross-market converter rules (npm-to-penguin and GitHub)**:
  - `target:linux-x64` is **not** a valid npm dist-tag because `encodeURIComponent(":")` is `"%3A"` (npm requires `encodeURIComponent(tag) === tag`).
  - From npm `package.json`: single-valued `os` / `cpu` / `libc` entries map directly to `os:*` / `arch:*` / `libc:*` (and `target:*` when unambiguous); `"penguin-internal"` in `keywords` maps to `internal`.
  - When mapping to or from npm dist-tags, because `NS` forbids `.`, replacing the first `.` ↔ `:` yields a lossless bijection (`target:linux-x64` ↔ `target.linux-x64`) that satisfies npm dist-tag rules.
  - From GitHub `topics` (`[a-z0-9-]+`), known namespace prefixes (`os-`, `arch-`, `target-`) map via a short prefix table.

---

### 4. Configuration, multi-machine sync, consent, and Server Lock (PRFC-0005 contract)

1. **`.project_config.toml` (`packages/core/src/state/project-config.ts`)**:
   - `PluginRequirement` extends to `{ version?: string; features?: string[] }`, recording only explicit user-chosen features (never `PartitionFeature` values and never auto-expanded backing packages).
   - `isMachineTable(key, value)` must be updated so a requirement table carrying `features` without `version` cannot collide with a 16-character `PLUGIN_MACHINE_ID` (either by checking against known `PluginRequirement` keys or always emitting `version = "*"` in table form).
2. **Fleet synchronization (`packages/server/src/machines/plugins-sync.ts`)**:
   - `WantedPlugin` and `POST`/`PUT /plugins/installed` carry user-selected `features` and include them in parity comparison.
   - Each remote machine evaluates its own `PartitionFeature`s locally when expanding and installing packages.
3. **Unified Dock and anti-silent-escalation (`PluginBatchInstallModal`)**:
   - The Dock keeps one flat row per package without nested trees.
   - When installing a new plugin `A` requires enabling a new feature on an already-installed upstream plugin `B` (with or without additional backing packages), both the feature escalation on `B` and any newly required packages must appear in the same `PluginBatchInstallModal` (attributed via `requiredBy: A`) for explicit confirmation.
4. **Server Lock and garbage collection (coordinating with PRFC-0005)**:
   - Server Lock (`freeze installation`) records each machine's final unified `features` set (including locally resolved `PartitionFeature` outcomes) along with exact versions and `sha512` `integrity` pins for every installed facade and backing package.
   - Uninstalling a facade or switching `config` features recomputes the static expansion closure across all Projects and removes unreferenced backing packages; switching features at the same package version must not be short-circuited by an unchanged version check.
   - Pure payload/library backing packages (`plugin.modules` empty and no library parts) installed through a confirmed `ifaces.json#deps` expansion are admitted by `vetInstalled` (while direct top-level installation of such bare payload packages remains rejected) and are never listed in `.project_config.toml` `[plugins]`.
5. **Prefix co-location and builtin facade boundary**:
   - When both a facade and its backing package are installed under the user plugin prefix `<root>/plugins/node_modules/`, the facade resolves its sibling backing package via standard Node resolution (`createRequire` / `import`), and because neither carries npm runtime dependencies, both work directly with no-npm desktop installations.
   - If a facade ships as a **builtin** plugin under `<installation>/plugins/` or pushed `hmr/` assets, Node's upward module lookup from that builtin prefix will **not** traverse into `<root>/plugins/node_modules/`; therefore a builtin facade must either bundle its host's backing package in the same builtin prefix or resolve user-prefix backing packages via a host-supplied prefix resolver.

---

## Invariants

[invariants]: #invariants

### Index Single-Artifact Symmetry

> Every package version row in the plugin index corresponds to exactly one archive artifact and carries no multi-artifact feature matrix.

Platform and feature payload splits are modeled as independent packages referenced by facade plugins in their static interface tables, while the index maintains only the single archive and its extracted metadata assets (icon, documentation, and static interface table). Breaking this invariant destroys parity with npm and forces index merging, channel selection, and asset caching into multi-variant complexity.

### Additive Feature Unification

> Every additive feature that may be requested by downstream plugins must compose purely under set union and preserve structural compatibility with the base interface surface.

Because a single harness process hosts one active copy of each plugin package, downstream feature requirements must unify by set union and be statically proven backward-compatible at build time. Allowing destructive or mutually exclusive downstream features would cause unresolvable conflicts across co-installed plugins.

### No Force Backend via Feature Import

> Hardware and execution backends (such as GPU, CUDA, or CPU) must be modeled strictly as user/machine configuration features and may never be exported as downstream feature imports.

General downstream consumers declare runtime preference and fallback order against a unified interface rather than statically binding a hardware backend (genuinely hardware-exclusive tools instead depend directly on that backend's dedicated service interface). Breaking this invariant strips operators and machines of deployment control and destroys cross-machine portability.

### Static Pre-Install Resolution and Integrity-Pinned Consent

> All feature-driven package expansions and newly activated features on already-installed upstream plugins must be resolved statically from integrity-pinned interface tables before downloading any archive, confirmed together in one prompt, and verified against the unpacked package's own interface table.

Index Server extraction and digest pinning of static interface tables enable zero-execution, tamper-evident, single-pass planning without two-stage installation. Allowing dynamic runtime installs, silent feature activation, or unverified pre-install metadata would undermine user consent and trust boundaries.

### Parser Isolation from Feature Patterns

> Feature expression lexing and LL(1) parsing are globally fixed, strictly disjoint from operator characters in all identifiers and values, and never controlled by any host classifier's validation pattern or allowlist.

The globally fixed parser always produces a validated expression tree first; each classifier's validation pattern or allowlist performs only post-parse semantic checking on the extracted value. Breaking this invariant lets plugin patterns corrupt parser behavior or introduce regular-expression backtracking and grammar ambiguities.

### Discovery Filter, Never Install Gate

> Flat atomic discovery tags in the plugin index control only default Market visibility filtering and external market conversion, and never block package installation.

Hard installation eligibility belongs solely to the package's own platform constraints and static interface checks. Treating discovery tags as an install gate would silently turn presentation metadata into a second, drifting source of installation truth.

---

## Drawbacks

[drawbacks]: #drawbacks

1. **Multi-package publishing overhead.** Heavy plugins that opt into platform or capability splitting must build, sign, and list multiple packages per release (mitigated by release automation; small native binaries continue to ship as single fat packages).
2. **Phase 1 classifier ceiling.** Restricting `depMatrix` to built-in `PartitionFeature` classifiers initially means exotic host environments must rely on `kind: "config"` overrides or runtime `PluginStatusCheck` guidance until promoted to a built-in classifier.
3. **Build-time upstream presence.** Inferring downstream `kind: "additive"` features automatically requires the upstream package's `ifaces.json` to be present in `devDependencies` at build time.

---

## Rationale and alternatives

[rationale-and-alternatives]: #rationale-and-alternatives

- **Alternative 1: Multi-artifact `[[artifacts]]` matrices in `index.json` / `manifest.toml`.** Rejected because it breaks 1:1 parity with npm, complicates `newestPerName` / `mergeIndexes` / `selectIndexChannel`, and risks $2^N$ build explosion.
- **Alternative 2: Two-stage installation (install lightweight facade, then prompt again for backing packages).** Rejected because it degrades consent UX; extracting `ifaces.json` on the Index Server (extending the existing `assets.ts` pipeline) yields single-pass resolution cleanly.
- **Alternative 3: Host-level `mode: "redirect"` in `loader.ts`.** Rejected to avoid hidden loader magic; letting facade plugins compose modules explicitly is easier to reason about and debug.
- **Alternative 4: Allowing full `FeatureExpr` strings inside Market `tags`.** Rejected because external market converters (npm, GitHub, third-party registries) would become brittle and overly complex; keeping `FeatureExpr` in `ifaces.json` and flat atomic tags in `tags` preserves a clean separation.

---

## Prior art

[prior-art]: #prior-art

- **Cargo Features & `cfg(...)`**: established feature unification and declarative platform predicates. This RFC tightens Cargo's model by enforcing build-time structural additivity via `checkIfaces`, separating user/machine `config` variants from downstream-requestable capabilities, and isolating `FeatureExpr` parsing from classifier patterns.
- **`esbuild` / `swc` / `rollup` facade + platform subpackages**: proved the ergonomics of a lightweight facade package paired with per-target native subpackages in the npm ecosystem, adapted here without relying on `npm optionalDependencies` so no-npm desktop installations and unified consent work identically.
- **VS Code Extension Packs & pre-extracted manifests**: showed the value of serving static package metadata before tarball download for single-step consent.

---

## Unresolved questions

[unresolved-questions]: #unresolved-questions

1. **Same-version shorthand in `Deps`**: for lockstep-released subpackages (such as `@penguinharness/agent-state-git-linux-x64`), should TS source allow omitting `@version` (or writing `version: "self"`) so `gen-ifaces` fills the current `package.json#version` into `ifaces.json`?
2. **Module booting of backing packages with `plugin.modules`**: when a facade's `deps` resolves to another package that declares `plugin.modules`, should the host auto-boot it in the expanded closure or only place it in `node_modules` for the facade to import and wire explicitly?
3. **Trust model for future third-party `PartitionFeature` classifiers**: when custom non-built-in `PartitionFeature` components are eventually permitted beyond Phase 1, what signing, allowlist, or pre-confirmation gate should govern running their `check()`?

---

## Future possibilities

[future-possibilities]: #future-possibilities

- **Index Server precomputed query endpoints**: beyond serving extracted `ifaces.json` files, an Index Server can pre-index dependency and feature graphs to answer full closure queries in a single round trip.
- **Trusted external `PartitionFeature` ecosystem**: extending `depMatrix` beyond built-in classifiers via signed, zero-dependency classifier packages without altering `FeatureExpr` syntax or `ifaces.json` format.
- **Unifying `sandboxDefaultFor`**: existing OS-based default sandbox selection can gradually align with `OsFeature` under the same `PartitionFeature` vocabulary.

---

## Changes

### v1.1.0

- Added: dual integrity pinning (`ifacesIntegrity`) for pre-install fetched and post-unpack `ifaces.json` plus integrity-keyed asset caching, closing pre-consent mirror tampering.
- Added: 3-part Linux libc target support (`linux-x64-gnu` / `linux-x64-musl`) in `TargetFeature` and explicit no-npm desktop (`direct-install`) compatibility notes.
- Added: builtin-facade vs `<root>/plugins/` prefix co-location boundary and strict top-level rejection vs expansion-only admission for pure payload backing packages.
- Fixed: removed dummy `RootModule` wrapper from Example 1, clarified that metadata-only `Deps` / `AdditiveFeature` declarations need not be instantiated at runtime, noted the dedicated-service-interface path for hardware-exclusive tools under `No Force Backend`, and cleaned internal identifiers out of `Invariants` per PRFC-0022.

### v1.0.0

- Initial version (draft).

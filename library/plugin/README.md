# @prismshadow/penguin-library-plugin

## Overview

L1 pure-mechanism plugin substrate for the platform host: pre-assembly loading, interface verification, unsatisfied-plugin isolation, static library discovery, declarative plugin configuration, transactional package installation, registry and mirror fetching, and system-app locking metadata. Product-facing marketplace curation, server-module approval governance, and WebUI management live in `@penguinharness/plugin-webui`.

## Boundary

Pre-assembly loading resides in process-scoped resources so loaded module definitions survive hot swaps without forcing re-imports. `PluginHost` collects each loaded package's modules, stand-ins, file stamp, and generated `ifaces.json` table and is claimed dynamically via `pluginHostFrom` rather than held in module-level state that a standalone pushed bundle would duplicate. Before activating an external package, `loadPluginHost` resolves entries (including confined flat directory layouts that avoid nested `node_modules`), vetting confirms package manifests and runtime entries stay inside the package root, and interface checks compare declarations against the host interface table. During boot, `bootWithoutUnsatisfied` drops contributions targeting unsupported slots and excludes implicated plugins from the current generation without mutating `PluginHost`.

Static discovery separates Agent-level content from booted server code (`PRFC-0010`). {@link PluginLibraryModule} owns the data-only library slots ({@link PluginLibraryModule.cards}, {@link PluginLibraryModule.skills}, {@link PluginLibraryModule.hooks}, {@link PluginLibraryModule.mcpServers}, {@link PluginLibraryModule.workbenches}, {@link PluginLibraryModule.features}, {@link PluginLibraryModule.deps}, and {@link PluginLibraryModule.docs}), while {@link PluginLibrary} reads packages directly from disk so content-only plugins need no startup code and every caller shares one view. Likewise, {@link SystemAppModule} collects {@link SystemAppModule.apps} into {@link SystemApps}, and pre-boot helpers inspect `ifaces.json` directly without importing plugin code.

Declarative plugin settings split across two nodes to keep the boot graph acyclic. {@link PluginConfigProvider} collects static group schemas from {@link PluginConfigProvider.groups}, persists one server-global document per group via {@link Settings}, and exposes pull/watch reads through {@link PluginConfig} alongside masked entries through {@link PluginConfigEntries}. {@link PluginConfigPage} sits above the store to serve {@link PluginConfigAdmin} by merging live notices, actions, and status checks from {@link PluginConfigPage.status} contributors. Source policy composes on top of {@link PluginConfigProvider.groups} via {@link PluginSourceSettings}, {@link PluginMirrorSettings}, and {@link PluginIndexModule} ({@link IndexSources}), while a lightweight embedded-index entry exposes platform sandbox defaults without pulling in remote registry fetching.

Package transfers sit behind {@link PluginPackages} (implemented by {@link NpmPluginPackages}) so callers stay independent of whether `npm` is installed on the host. When `npm` is present it handles registry operations and local packing while release-channel tarballs are streamed and integrity-checked before unpacking; when `npm` is absent, dependency-free and script-free packages are verified and placed directly under the data root prefix. Shared wire types and the abstract {@link PluginModules} contract remain in this L1 package so upper layers and the host never depend downward on `@penguinharness/plugin-webui` or upward on `@prismshadow/penguin-library-machine`.

**Non-goals:** No marketplace curation or picture proxying, no HTTP route mounting onto {@link HttpModule.routes}, no browser management pages or WebUI compilation (owned by `@penguinharness/plugin-webui` and `@prismshadow/penguin-library-toolchain`), no concrete {@link PluginModules} approval-ledger service, no CLI subcommand dispatch, no cross-process prefix locking (locking is scoped within one process across bundled copies and hot-swapped generations), no encryption of configuration secrets at rest (secrets are stored clear inside {@link Settings} and masked at API boundaries), and no migration of legacy root-level `plugins.json` files (`PRFC-0010`).

## Invariants

### Contract verification and fault isolation before activation

> External plugins are checked against the host interface table before activation, and `bootWithoutUnsatisfied` drops unsupported slot contributions or excludes implicated plugins from the current generation without mutating `PluginHost` (while rejecting faults not traced to a plugin).

Letting one incompatible plugin abort startup bricks recovery paths after a hot push, whereas mutating `PluginHost` would permanently drop plugins that a later compatible build can run.

### Host-authoritative interface folding and confined package admission

> `PluginHost` preserves existing host interface and type declarations when folding plugin `ifaces.json` tables, and package vetting admits a directory only when `package.json`, any `ifaces.json`, and any declared runtime code entry are regular files resolving strictly inside the package root (with flat directory bases additionally requiring exact package-name matching against declared dependencies).

Overriding host declarations breaks wiring across the plugin boundary, while admitting escaping symlinks or undeclared flat directories lets untrusted packages read arbitrary host files or bypass loader rules.

### Transactional prefix mutation and cross-generation recovery

> Each prefix-mutating install holds the in-process prefix lock and records a process-tagged journal and snapshot before altering `<root>/plugins/`, restoring the snapshot on cancellation, failure, or startup recovery only when an `open` journal belongs to an earlier process.

Partial unpacks corrupt subsequent loads and destroy working versions on upgrade, while ignoring process identity would let a hot-swapped generation roll back an active in-flight install.

### Fail-closed integrity and transport policy for remote assets

> Extracted index assets and server-downloaded release-channel tarballs require canonical 64-byte `sha512-<base64>` [SRI](https://www.w3.org/TR/SRI/) verification before use (and against the lockfile entry when installed via `npm`), and shared fetches allow only HTTPS (or credential-free loopback HTTP) with no downgrade across redirects.

Skipping digest pins or permitting unverified redirects lets a compromised mirror or registry substitute arbitrary plugin metadata or executable code.

### Pre-consent static feature resolution (`PRFC-0027`)

> Pre-install planning evaluates host partitions and monotone additive feature unions solely from integrity-pinned `ifaces.json` metadata fetched from authorized origins, failing immediately on version conflicts or dependency cycles without downloading `.tgz` archives before consent.

Downloading package tarballs prior to consent exposes the host to unapproved transfers and obscures conflicts that should abort before any prefix mutation begins.

# Changelog
All notable changes to `plugins/agent-state-gitcl` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-03
### Added
- In-process gitoxide Agent State engine and General settings engine selector: Added `@penguinharness/agent-state-gix` as the default preinstalled Agent State Git engine backed by in-process `gitoxide` across all eight native desktop and server targets, kept `@penguinharness/agent-state-gitcl` as an optional built-in Git CLI engine, and added an **Agent State Engine** selector in Settings -> General. ([#1941](https://github.com/Prism-Shadow/penguin-harness/pull/1941))

[0.1.0]: https://github.com/Prism-Shadow/penguin-harness/tree/agent-state-gitcl/v0.1.0

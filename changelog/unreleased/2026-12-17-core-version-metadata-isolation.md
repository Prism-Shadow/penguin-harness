# Isolate core build metadata and preserve release stamping

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `core`, `ci`, `tooling`
- **PR:** [#2284](https://github.com/Prism-Shadow/penguin-harness/pull/2284)

[Chinese](2026-12-17-core-version-metadata-isolation.zh.md)

Moved `VERSION`, `BUILD_DATE`, `BUILD_COMMIT`, and `userAgent()` into a dependency-free internal module while keeping `@prismshadow/penguin-core` public exports unchanged.

## Details

- Re-exported the constants and `userAgent()` from the package root while switching internal LLM and MCP consumers to import them directly rather than through the root barrel.
- Updated Docker, npm, desktop, and release build workflows to stamp the moved module, keeping fallback detection for historical tags where those definitions lived in `index.ts`, and aligned packaging and installer CI triggers with the new path.

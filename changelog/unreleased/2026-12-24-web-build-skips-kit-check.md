# The Web App's build no longer checks the component kit first

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-24-web-build-skips-kit-check.zh.md)

After every edit to the component kit, the next build, type check or dev start of the Web App checked the whole kit before it wrote the kit's type declarations. It now writes them without the check, in about 4 seconds of processor time instead of 11.

## Details

- An error inside the kit no longer stops the Web App's build. The kit's own `typecheck` reports it, locally and in CI.
- The build no longer compresses every output file only to print its compressed size.

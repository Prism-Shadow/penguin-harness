# The app's install image builds in two thirds of the work

- **Date:** 2026-12-30
- **Type:** process
- **Scope:** `scripts`, `library`
- **PR:** [#2594](https://github.com/Prism-Shadow/penguin-harness/pull/2594)

[中文版](2026-12-30-image-without-declarations.zh.md)

Every desktop package and every push builds the libraries once more for the install image. It no longer makes their type declarations, which nothing in the image reads, and writes the interface tables once instead of twice. On a busy Mac the image took 442 seconds of processor time instead of 664; what it holds is the same.

## Details

- `PENGUIN_BUILD_JS_ONLY=1` now also leaves out the libraries' declarations, so CI's test jobs and the dev server's first build do less. Declarations of an earlier full build stay where they are.
- The built-in plugins are built in one pnpm call, several at once.

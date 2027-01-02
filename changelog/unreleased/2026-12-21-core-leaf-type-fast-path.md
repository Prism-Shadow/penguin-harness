# Interface checks decide plain leaf types without compiling them

- **Date:** 2026-12-21
- **Type:** refactor
- **Scope:** `core`
- **PR:** [#2328](https://github.com/Prism-Shadow/penguin-harness/pull/2328)

[中文版](2026-12-21-core-leaf-type-fast-path.zh.md)

Assignability checks between plain primitives, literals and literal unions (`"string"`, `"'a'"`, `"'a'|'b'"`, `"1"`, `"true"`) are answered in plain JavaScript instead of compiling both sides with arktype, and the plugin manifest schema is built on the first manifest read instead of at import.

## Details

- `dataExtends` takes the fast path only for those forms and hands every other expression (constraints such as `"string > 0"`, keywords such as `"number.integer"`, arrays, grouping) to arktype as before; a test checks the fast answers against arktype's for every pair of a leaf grid.
- On a 400-pair leaf grid in a fresh process the checks took 1.1–1.6 ms instead of 3.9–6.5 ms, and a decided pair no longer adds nodes to arktype's process-wide registry.

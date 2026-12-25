# The build notices when a rule in a list changes sides with a plugin's rule

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `web`

[中文版](2026-12-25-cascade-check-reads-lists.zh.md)

The build puts the styles that only plugins use into a sheet of their own, and stops if one of them would then win over a rule it lost to before. It missed rules that name the element inside `:is(…)` or `:where(…)`. It now reads those too. Nothing looks different: the build had no such case.

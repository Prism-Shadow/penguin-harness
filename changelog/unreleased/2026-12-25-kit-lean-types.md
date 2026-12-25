# The component kit's types are a tenth shorter

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`

[中文版](2026-12-25-kit-lean-types.zh.md)

An Agent that writes a page reads the kit's type declarations. They no longer repeat what a type already says.

## Details

- A component's signature names its props once: `props: Props` in place of `{ className, …props }: Props`.
- `ReactElement` stands without its default arguments, and lines are indented with tabs.
- `export` stands at each declaration, in place of a list of the same names at the end.
- The notes on the built-in texts stay in the source. The site's i18n page lists the texts in both languages.
- Every exported type is the same as before.

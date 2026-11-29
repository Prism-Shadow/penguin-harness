# Design RFCs (PRFC)

This directory is PenguinHarness's design RFC surface: one design decision per document, named `PRFC-NNNN-slug.md`. Every document here was migrated from the design repository [penguin-harness-design](https://github.com/Prism-Shadow/penguin-harness-design), where the same files live under its `rfcs/` directory. The migration collected both states: the documents landed on that repository's default branch, and the drafts still carried by its open or draft design pull requests. The landed documents are in this directory; each draft arrives in its own pull request, and until then its index row names the document without a link.

[中文版](README.zh.md)

## Conventions for this surface

1. **An RFC and the implementation changes it corresponds to are never submitted in the same pull request**; the two merge independently.
2. **Once an RFC has landed, it should not be modified frequently.**
3. **When a modification is truly needed, the version number (rev) must be raised** — e.g. `v2.0.0`.
4. **Every modification lists that revision's change items at the end of the document, under a `## Changes` section** — `### v2.0.0` with `- Added…` / `- Removed…` / `- Updated…` entries.

## Shape of a document

Each document keeps its title line (`# PRFC-NNNN …`), metadata bullets and body; section names follow the Rust RFC template ([TEMPLATE.md](TEMPLATE.md)). Every RFC is a pair — `PRFC-NNNN-slug.md` in English and `PRFC-NNNN-slug.zh.md` in Chinese, the same design in both languages — and the language link at the top of each file switches between them; the index below links the English file.

- **The header holds what never changes**: `Feature Name`, `Start Date`, and optionally `Related` RFCs. It carries no pull-request bullets, no `Rev` line and no provenance marker; CI refuses them.
- **`## Invariants` is optional** ([PRFC-0022](PRFC-0022-rfc-invariant.md)): a document without a property that must always hold leaves it out.
- **`## Changes` closes every document**, recording each revision as a SemVer `### vX.Y.Z` heading, starting at `v1.0.0`; the Chinese pair records the same versions.

## Header facts the site computes

An RFC page shows three facts above the body, none of them written in the document:

- **Current version** — the highest `### vX.Y.Z` under `## Changes`.
- **Related PRs** — every pull request labeled `request-for-comments` that edits the document, and every pull request labeled `PRFC-NNNN`. A workflow adds both labels when a pull request edits the document, and `PRFC-NNNN` when its title names the RFC; a maintainer adds `PRFC-NNNN` to any other implementation pull request.
- **Update time** — the last date one of those pull requests was opened or merged into `main`; a closed, unmerged pull request does not count.

A change to a document's body raises its version; a change to its header alone does not.

## Numbering

Numbers and filenames carry over from the design repository unchanged. The number `0013` is retired: the HMR RFC was drafted as PRFC-0013 and renumbered to PRFC-0002 before it landed.


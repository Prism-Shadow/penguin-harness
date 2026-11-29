# Design RFCs (PRFC)

This directory is PenguinHarness's design RFC surface: one design decision per document, named `PRFC-NNNN-slug.md`. Every document here was migrated from the design repository [penguin-harness-design](https://github.com/Prism-Shadow/penguin-harness-design), where the same files live under its `rfcs/` directory. The migration collected both states: the documents landed on that repository's default branch, and the drafts still carried by its open or draft design pull requests. The landed documents are in this directory; each draft arrives in its own pull request, and until then its index row names the document without a link.

[中文版](README.zh.md)

## Conventions for this surface

This RFC surface is managed with [ArtificialSpectrum (`artspec`)](https://github.com/Prism-Shadow/artspec). **Always use the bundled [`artspec-rfcs`](../.agents/skills/artspec-rfcs/SKILL.md) skill** when drafting, revising, or reviewing RFCs, and verify locally with `pnpm --filter @prismshadow/penguin-landing exec artspec check-rfcs --base origin/main`.

1. **An RFC and the implementation changes it corresponds to are never submitted in the same pull request**; the two merge independently — and implementation does not have to wait for an open RFC to merge.
2. **RFCs discuss invariant design, not plans or code dumps**: never write rollout plans, paste full interfaces verbatim, or link to GitHub code permalinks (`/blob/`, `/tree/`, `/commit/`).
3. **Once an RFC has landed, it should stay stable.** Before merging, ask whether the design is truly ready.
4. **At most one SemVer per PR under `## Changes`**: modifying a landed RFC's body requires raising `### vX.Y.Z`, and a single PR may add at most one new SemVer entry per RFC (update it in place during review).
5. **Check the `artspec-rfcs` box in the PR description**: CI enforces `- [x] I have written/updated this RFC in accordance with artspec-rfcs.` on RFC PRs.

## Shape of a document

Each document keeps its title line (`# PRFC-NNNN …`), metadata bullets and body; section names follow the Rust RFC template ([TEMPLATE.md](TEMPLATE.md)). Every RFC is a pair — `PRFC-NNNN-slug.md` in English and `PRFC-NNNN-slug.zh.md` in Chinese, the same design in both languages — and the language link at the top of each file switches between them; the index below links the English file.

- **The header holds what never changes**: `Feature Name`, `Start Date`, and optionally `Related` RFCs. It carries no pull-request bullets, no `Rev` line and no provenance marker; CI refuses them.
- **`## Invariants` is optional** ([PRFC-0022](PRFC-0022-rfc-invariant.md)): a document without a property that must always hold leaves it out.
- **`## Changes` closes every document**, recording each revision as a SemVer `### vX.Y.Z` heading, starting at `v1.0.0`; the Chinese pair records the same versions.

## Header facts the site computes

An RFC page shows three facts above the body, none of them written in the document:

- **Current version** — the highest `### vX.Y.Z` under `## Changes`.
- **Related PRs** — every pull request labeled `request-for-comments` that edits the document. A workflow adds the existing `request-for-comments` label automatically when a pull request touches `rfcs/PRFC-NNNN-*.md`.
- **Update time** — the last date one of those pull requests was opened or merged into `main`; a closed, unmerged pull request does not count.

A change to a document's body raises its version; a change to its header alone does not.

## Numbering

Numbers and filenames carry over from the design repository unchanged. The number `0013` is retired: the HMR RFC was drafted as PRFC-0013 and renumbered to PRFC-0002 before it landed.


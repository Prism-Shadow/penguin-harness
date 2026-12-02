---
name: artspec-rfcs
description: Draft, revise, version, and validate design RFC documents managed by ArtificialSpectrum (artspec). Use when creating a new RFC, updating a landed RFC's body, authoring ## Invariants or SemVer ## Changes sections, keeping bilingual RFC pairs in sync, or diagnosing check-rfcs CI failures.
---

# Agentic RFC Contract (`artspec-rfcs`)

Read `artspec.config.json` at the repository root first to learn this repository's `rfcs.dir`, `rfcs.prefix` (e.g. `RFC` or `PRFC`), `languages` (e.g. `["en"]` or `["en", "zh"]`), `rfcs.requiredSections`, and `rfcs.headings`. If `artspec.config.json` is absent, use the defaults (`dir: "rfcs"`, `prefix: "RFC"`, `languages: ["en"]`, headings `Changes` / `Invariants`).

## Design Philosophy — What Belongs in an RFC

1. **Record only what does not change — never paste full interfaces**:
   - An RFC captures durable concepts, boundaries, and invariants. A common mistake is pasting an entire `interface`, struct, or schema verbatim when not every field is worth freezing in an RFC.
   - **Change-frequency litmus test**: it can be hard to distinguish "design" from "implementation", **but it is easy to distinguish what changes**. If a description in an RFC has to be edited frequently across PRs, that part is implementation detail — stop patching it and revise it to capture only the truly invariant design underneath.
2. **An RFC is NOT a plan**:
   - Never use an RFC to record rollout plans, task checklists, schedules, or "what we are going to build next".
   - Write the **design you intend to establish** and discuss its concepts, contracts, trade-offs, and invariants.
3. **Do not link outside RFCs unless it is a permanent link to another specification**:
   - Link freely to sibling RFCs and to **permanent external specifications** (e.g. the WHATWG HTML Standard, SemVer 2.0, W3C TR, IETF RFCs).
   - **Never link to GitHub code permalinks** (`/blob/`, `/tree/`, `/commit/`, `/raw/`) or relative source paths (`../src/...`) — code pointers are implementation details, not specification. CI rejects them.
4. **Keep RFCs stable — ask "is it truly ready?" before merging**:
   - Landed RFCs are meant to stay stable. Before merging an RFC PR, explicitly ask: *is this design really ready to settle?*
   - **Implementation does not need the RFC to be merged first.** Even an **open** RFC PR is already a valid, valuable reference for implementation; let implementation validate the design before merging the RFC.

## Core Rules

1. **Separate design from implementation**: An RFC and its implementation code ship in separate pull requests.
2. **Filename, numbering & labels**:
   - Name files `<PREFIX>-NNNN-<kebab-slug>.md` (and `<PREFIX>-NNNN-<kebab-slug>.<lang>.md` for every secondary language in `languages`).
   - Run `pnpm --filter @prismshadow/penguin-landing exec artspec allocate-rfc` to allocate the **first unused 4-digit number** across landed files and **OPEN** `request-for-comments` PRs (**CLOSED** unmerged PRs are excluded and their numbers are reusable).
   - **Collision resolution**: if two open PRs pick the same RFC number, the **smaller PR number wins**. Re-run `pnpm --filter @prismshadow/penguin-landing exec artspec allocate-rfc --fix` on the losing PR branch to renumber its files, internal references, and `taxonomy.json` to the next unused number.
   - **Mutually-exclusive PR labels**: `request-for-comments` marks PRs introducing a **new** RFC; `rfc-revision` marks PRs **revising** existing landed RFC(s). They are never applied to the same PR.
3. **Immutable static header — NEVER write PR links or revisions by hand**:
   - Keep only timeless metadata at the top: `Feature Name`, `Start Date`, optional `Category` (required when `<rfcs.dir>/taxonomy.json` exists and the RFC is not listed there — set to a valid group path or parent RFC such as `Modules & Plugins` or `PRFC-0003`), and optional `Related` RFC links.
   - **Forbidden in headers**: `RFC PR`, `PRFC PR`, `Implementation PR`, `Updated by`, `Rev`, `修订`, or provenance blockquotes. CI rejects them.
   - The site computes **Version** (highest SemVer under `## Changes`), **Latest PR** and per-version release PRs (all PRs labeled `request-for-comments` or `rfc-revision` touching the RFC file), and **Updated** date automatically.
4. **Optional `## Invariants`** (or localized heading configured in `rfcs.headings`):
   - Omit when the design carries no permanent property.
   - When present, include only properties that pass three checks: **speaks concepts** (references defined concepts, not file paths), **matters** (breaking it defeats the RFC's purpose), and **survives implementation** (holds even if every implementing file is rewritten).
   - Follow the repo's configured style (`blockquote`: `### <Name>` followed by a one-sentence `> ...` statement; `bullet`: `- **Name**: ...`; or `any`).
   - Retire an invariant only by name in a new revision recorded under `## Changes`.
5. **Mandatory SemVer `## Changes` — at most ONE SemVer per PR** (or localized heading configured in `rfcs.headings`):
   - Every RFC closes with `## Changes`, starting at `### v1.0.0`.
   - Every heading must be unique and valid SemVer 2.0 (`vMAJOR.MINOR.PATCH`, never `v0.0.0`).
   - **Body edit ⇒ version bump**: modifying a landed RFC's body (anything at or after the first `## ` heading) requires raising the highest `### vX.Y.Z` heading. Header-only edits do not require a bump.
   - **One SemVer per PR (strictly enforced by CI)**: a single PR may introduce **at most one** new `### vX.Y.Z` entry per RFC (a brand-new RFC has exactly one entry; a revision PR adds at most one entry above the base branch). When iterating on review feedback before merge, **update that same single SemVer entry in place** — never append `v1.1.0`, `v1.2.0`, `v1.3.0`, … for each commit inside the same PR.
   - Across multi-language pairs, every language file must list the **exact same set of version headings**.
6. **No code permalinks or non-spec links**:
   - Do not include GitHub code permalinks (`/blob/`, `/tree/`, `/commit/`, `/raw/`) or relative links escaping the RFC directory (`../...`). CI rejects them.
7. **Mandatory PR description checklist**:
   - Every pull request that adds or modifies an RFC **must** include a checked confirmation box in the PR description attesting that the RFC follows `artspec-rfcs`:
     ```markdown
     - [x] I have written/updated this RFC in accordance with `artspec-rfcs`.
     ```
     (Localized text such as `- [x] 已按照 artspec-rfcs 书写 RFC` is also accepted as long as the box is checked `[x]` and names `artspec-rfcs`.)
   - `check-rfcs.yml` enforces this checkbox on PR open, edit, reopen, and push.

## Multi-Language Pairs

When `languages` includes more than one locale (e.g. `["en", "zh"]`):

- Ship all language files in the same pull request; mirror sections, invariants, and SemVer `## Changes` version headings across the pair.
- Link counterparts directly below the H1 (e.g. `[中文版](RFC-NNNN-slug.zh.md)` and `[English](RFC-NNNN-slug.md)`).
- Keep code identifiers, filenames, and SemVer headings verbatim in English.

## Templates

Read the templates in `references/template.en.md` (and `references/template.zh.md` for Chinese pairs) before drafting a new RFC.

## Verification & Pre-Merge Checklist

Before opening or updating a PR, run:

```sh
npx artspec check-rfcs --base origin/main
```

Fix every reported error before requesting review, ensure the PR description contains the checked `artspec-rfcs` box, and before merging ask: **is this RFC truly ready to stabilize, or should implementation validate it while the RFC remains open?**

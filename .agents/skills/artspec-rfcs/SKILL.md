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
   - **Collision resolution**: if two open PRs pick the same RFC number, the **smaller PR number wins**. Re-run `pnpm --filter @prismshadow/penguin-landing exec artspec allocate-rfc --fix` on the losing PR branch to renumber its files and internal references to the next unused number.
   - **Mutually-exclusive PR labels**: `request-for-comments` marks PRs introducing a **new** RFC; `rfc-revision` marks PRs **revising** existing landed RFC(s). They are never applied to the same PR.
3. **Immutable static header — NEVER write PR links or revisions by hand**:
   - Keep only timeless metadata at the top: `Feature Name`, `Start Date`, `Category` (required — declare `- Category:` directly in the RFC's own header as a category path like `Meta`, `Modules & Plugins`, `Harness / Observability`, `Harness / Agent`, `Harness / Runtime`, `Harness / Distribution`, or another RFC's number like `PRFC-0001` / `PRFC-0003`), and optional `Related` RFC links.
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

Read `rfcs/TEMPLATE.md` (mirrored in `references/template.en.md` and `references/template.zh.md`) before drafting a new RFC. Keep the English `##` headings in `.zh.md` counterparts so bilingual pairing stays aligned.

## Title Style Guide

Name the durable subject as a concise noun phrase following IETF RFC conventions (~8,900 RFCs: ~31% plain noun phrases like `HTTP Semantics` [RFC 9110] / `HTTP/3` [RFC 9114]; ~55% relational with `for`/`in`/`:`/`over` like `URI: Generic Syntax` [RFC 3986] / `EPP Transport over QUIC` [RFC 10087]; <2% leading verbs; <1% trailing `Specification` in RFC 8000+). Avoid stacked qualifiers (`Optional`, `Automatic`, `Zero-Overhead`) and align the filename slug with the title.

- **Good:** `Tool Approval Policy`, `Workspace Grants for Tool Approval`, `Branching Replay in Session Checkpoints`, `Tool Streaming over Local Sockets`
- **Bad:** `Optional Configurable Per-Session Safe Tool Approval Workflow`, `Add Persistent Background Task Execution Support for Agents`

## Section Writing Guide

Follow `rfcs/TEMPLATE.md` section-for-section; keep every section anchored in durable design rather than implementation snapshots:

| Section | What to write | What to avoid |
| --- | --- | --- |
| `## Summary` | One short paragraph (2–4 sentences) stating the concept/contract defined and its outcome. | PR history, storytelling, or task checklists. |
| `## Motivation` | Why the current harness boundary is ambiguous or broken and what use cases require this design. | One-off bug reports, schedules, or sprint plans. |
| `## Guide-level explanation` | Teach the feature as if already shipped: mental model, named concepts, and concrete examples. | Internal implementation details or file paths. |
| `## Reference-level explanation` | Durable contracts, interaction with sibling RFCs, lifecycle semantics, and corner cases. | Full `interface`/schema dumps, code permalinks, or rollout phases. |
| `## Invariants` *(optional)* | Permanent properties (`### <Name>` + `> ...`) that survive rewrites, plus what breaks if violated. | Restating ordinary behavior; omit when none apply. |
| `## Drawbacks` | Honest costs, complexity, or limitations of adopting this design. | Writing "None" or hiding real trade-offs. |
| `## Rationale and alternatives` | Why this design fits best, 1–3 rejected alternatives, and the cost of doing nothing. | Re-explaining the whole spec instead of comparing choices. |
| `## Prior art` | Relevant lessons (good and bad) from other systems, standards, or papers. | Unrelated name-dropping without takeaways. |
| `## Unresolved questions` | Open questions to settle before merge or stabilization, plus explicit non-goals. | Turning this into a backlog or implementation task list. |
| `## Future possibilities` | Natural follow-up extensions that stay out of scope for this RFC. | Commitments or release roadmaps. |
| `## Changes` *(mandatory)* | SemVer `### vX.Y.Z` headings starting at `### v1.0.0`, 1–3 concise spec-change bullets per version. | Commit logs or multiple new SemVer entries in one PR. |

Never add planning sections such as `## Implementation Plan`, `## Rollout`, `## Milestones`, or `## Task Checklist`.

## Verification & Pre-Merge Checklist

Before opening or updating a PR, run:

```sh
pnpm --filter @prismshadow/penguin-landing exec artspec allocate-rfc
pnpm --filter @prismshadow/penguin-landing exec artspec check-rfcs --base origin/main --check-open-prs
```

If a number collision is reported against an earlier open PR, run `pnpm --filter @prismshadow/penguin-landing exec artspec allocate-rfc --fix` to renumber automatically. Fix every reported error before requesting review, ensure the PR description contains the checked `artspec-rfcs` box, and before merging ask: **is this RFC truly ready to stabilize, or should implementation validate it while the RFC remains open?**

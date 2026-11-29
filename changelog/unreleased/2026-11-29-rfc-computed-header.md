# RFC pages compute their version, update time and related pull requests

- **Date:** 2026-11-29
- **Type:** process
- **Scope:** `landing`, `ci`, `tooling`

[中文版](2026-11-29-rfc-computed-header.zh.md)

The RFC documents stopped carrying hand-kept pull-request and revision lines, and each RFC page gained a header the site computes: the current version, the update time and the related pull requests.

## Documents

- The `PRFC PR` and `Implementation PR` bullets, the `Rev` / `修订` lines and the provenance markers (`Source` / `来源`, `Unmerged revision`) were removed from every document under `rfcs/`, and PRFC-0020's merged-status line with them. Bodies and `## Changes` were not touched.
- `rfcs/TEMPLATE.md`, `rfcs/README.md` and `.github/CONTRIBUTING.md` describe the header as `Feature Name`, `Start Date` and an optional `Related`, `## Invariants` as optional and `## Changes` as required.

## Labels

- Only the single existing `request-for-comments` label is used — no per-RFC labels are created.
- The new `Label RFC PRs` workflow adds `request-for-comments` automatically when a pull request edits `rfcs/PRFC-NNNN-*.md`. It runs on `pull_request_target` from the base branch and never creates or removes labels.
- `label-rfc-prs.mjs` backfills `request-for-comments` on any historical RFC pull request that lacks it and refreshes the offline snapshot.

## RFC pages

- The PR status snapshot records each `request-for-comments` pull request's `createdAt`, `mergedAt` and `closedAt` timestamps while keeping the existing incremental cache contract (merged PRs are immutable and never re-fetched; open/draft PRs refresh at most once every 24 hours).
- An RFC page shows **Current version** (the highest `### vX.Y.Z` under `## Changes`), **Updated** (the last date a related `request-for-comments` pull request was opened, or merged into `main`; closed ones do not count) and **Related PRs**.
- A document under `rfcs/` counts as landed whatever its header says, so the RFC routes no longer look for a provenance marker. Among pull requests carrying the same major version, the first one is an entry's main pull request.
- The Pages build passes its token to `gh`, so the RFC pages read fresh pull-request data, and pushes touching `rfcs/` redeploy the site.

## Checks

- `Check RFCs` runs `scripts/check-rfcs.mjs`: file names and language pairs, required sections, SemVer `## Changes` versions that match across the pair, well-formed `## Invariants` entries when present, no hand-kept header lines, and a higher version when a landed document's body changes. A change to the header alone needs no new version.

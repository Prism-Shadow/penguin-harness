<!-- AI authors: Apply .agents/skills/penguin-harness-writing/SKILL.md when drafting or updating this PR. -->

## What this changes

<!--
One or two sentences on what the change does and why it was needed. English, the
repository's working language. Add `Closes <full issue URL>` if it answers a report — a
bare `#N` is ambiguous here, because issues and pull requests share one numbering space.
-->

## Verification

<!--
What you ran, and what it said. Pick the narrowest evidence that would have failed without
this change; the full chain CI runs is `pnpm build`, `pnpm format:check`, `pnpm typecheck`,
`pnpm test`, `sh scripts/test-installer.sh`, on Node >= 24.
-->

## Checklist

- [ ] Changelog entry pair under `changelog/unreleased/` — `YYYY-MM-DD-<slug>.md` and its `.zh.md` counterpart, following the [`artspec-changelog`](../.agents/skills/artspec-changelog/SKILL.md) skill and [changelog/README.md](https://github.com/Prism-Shadow/penguin-harness/blob/main/changelog/README.md).
- [ ] (If adding or editing `rfcs/`) I have written/updated this RFC in accordance with `artspec-rfcs` (`.agents/skills/artspec-rfcs/SKILL.md`).
- [ ] Docs updated where this changes documented behavior (README, `packages/docs/content/`).
- [ ] User-facing copy (both dictionaries, landing, docs): does each new or changed paragraph still fit at 360 px, and does it say anything its heading does not?
- [ ] No API key, bot token or other credential in the diff, the logs, or the screenshots.

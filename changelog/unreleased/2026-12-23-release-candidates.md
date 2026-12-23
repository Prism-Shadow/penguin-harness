# Release candidates

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** release workflow, OSS mirror, core, CLI, server, desktop, web, docs
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文](2026-12-23-release-candidates.zh.md)

A version can be published for testing before its release, under a tag such as `v0.3.0-rc.1`.

## Installing and leaving a candidate

- A candidate reaches only people who install one: from its GitHub pre-release, with `penguin update --release v0.3.0-rc.1`, or from npm at that version. There is no setting.
- Whoever runs a candidate is offered the next candidates and then the release, in the CLI, the Web App and the desktop app. After the release, only releases are offered.
- Whoever runs a release is never offered a candidate. The places installed versions look at (GitHub's latest release, the mirror's `latest.json`, npm's `latest`) move for releases only.
- [Try a release candidate](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/updates.en.md#try-a-release-candidate) covers the steps and the data directory.

## Publishing one

- The release workflow accepts `vX.Y.Z` and `vX.Y.Z-rc.N` and refuses any other tag before building.
- A candidate becomes a GitHub pre-release with a generated text, npm packages under the dist-tag `rc`, and assets on the mirror, whose new `rc.json` names the newest candidate. Plugins with their own version are not published from it.
- Its tag sits on the release branch and never moves; a failed candidate takes the next number. The changelog stays in `unreleased/` until the release.

## Comparing versions

- Versions are ordered by SemVer everywhere: `0.3.0-rc.2` comes before `0.3.0-rc.10`, and both before `0.3.0`. The suffix used to be ignored or read as a higher version.
- Desktop builds of a candidate name their update metadata `latest*.yml`, as a release's do.

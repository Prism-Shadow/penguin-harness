# Release candidates

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** release workflow, OSS mirror, core, CLI, server, desktop, web, docs
- **PR:** [#2414](https://github.com/Prism-Shadow/penguin-harness/pull/2414)

[中文](2026-12-23-release-candidates.zh.md)

A version can be published for testing before its release, under a tag such as `v0.3.0-rc.1`.

## Installing and leaving a candidate

- A candidate reaches only people who install one: from its GitHub pre-release, with `penguin update --release v0.3.0-rc.1`, or from npm at that version. There is no setting.
- Whoever runs a candidate is offered the next candidates and then the release, in the CLI, the Web App and the desktop app. After the release, only releases are offered.
- Whoever runs a release is never offered a candidate. The places installed versions look at (GitHub's latest release, the mirror's `latest.json`, npm's `latest`) move for releases only.
- [Try a release candidate](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/updates.en.md#try-a-release-candidate) covers the steps and the data directory.

## Publishing one

- The release workflow accepts `vX.Y.Z` and `vX.Y.Z-rc.N` and refuses any other tag before building.
- A candidate becomes a GitHub pre-release with a generated text, npm packages under the dist-tag `rc`, and assets on the mirror, whose new `releases/rc.json` names the newest candidate. The CLI and the desktop app also ask GitHub, so a mirror that is behind or cannot be read hides nothing.
- The GitHub pre-release stays a draft until every file is on it, since the repository accepts no file on a published one.
- A version with a pre-release part never becomes npm's `latest`: the npm job reads it from the version itself and stops when the tag's kind was decided otherwise.
- Its tag sits on the release branch and never moves; a failed candidate takes the next number. The changelog stays in `unreleased/` until the release.

## npm publishes in the order of installation

This holds for releases too.

- The plugin with its own version, Computer Use, is published before the server and the CLI, which need it at an exact version. It used to follow the GitHub Release, and a new npm install failed in between: for 3 h 30 min after 0.2.22.
- The CLI is published once npm serves the server. npm takes 10 to 16 minutes over the server, in which the CLI could be found but not installed.
- When npm lacks an exact version the packages need, the job stops before publishing them.

## Building the Docker image

- The image builds its packages in dependency order through `scripts/ci-build.mjs`, which a candidate's version needs. A pull request that touches the image builds it at a candidate's version.

## Comparing versions

- Versions are ordered by SemVer everywhere: `0.3.0-rc.2` comes before `0.3.0-rc.10`, and both before `0.3.0`. The suffix used to be ignored or read as a higher version.

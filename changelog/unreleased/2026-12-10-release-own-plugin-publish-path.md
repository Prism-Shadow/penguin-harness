# The release publishes the own-version plugins' tarballs as files

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `release`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-10-release-own-plugin-publish-path.zh.md)

The release job **Publish the own-version plugins to npm** now passes each tarball to `npm publish` as `./plugin-artifacts/<name>.tgz`. Without the leading `./`, npm read the path as a GitHub `owner/repo` shorthand and tried to clone it, so the first version the job had to publish rather than skip, `@penguinharness/computer-use@0.1.4` in v0.2.22, failed. An already released tag is published again by dispatching the workflow: `gh workflow run release.yml --ref main -f tag=v<version>`.

# The release's npm job runs its suites without the docs bundle

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `release`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-10-release-npm-suites-without-docs-bundle.zh.md)

The **Publish npm packages** job now moves the docs bundle aside while `scripts/release-npm.sh test` runs and puts it back before publishing, failing the job if the server package lost it. The suites therefore run in the same condition as CI's test jobs, which build no docs bundle. With the bundle present, every test server started the background `$PENGUIN_HOME/docs` sync and left it writing past dispose, and five server tests that delete or measure their data root failed on every attempt of v0.2.22's npm job. A dispatch also takes `docker=false`, which skips the Docker build: the image is not reproducible byte for byte, and rebuilding an already pushed version would move its tag to a new digest. The v0.2.22 npm packages are published by dispatching the workflow for the existing tag: `gh workflow run release.yml --ref main -f tag=v0.2.22 -f docker=false`.

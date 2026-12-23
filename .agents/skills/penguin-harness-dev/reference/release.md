# Preparing a release

Loaded on demand from `SKILL.md`. Everything here was reconstructed from a previous release's
commit rather than written down at the time — so when you deviate, record it here.

## The one rule that costs a version number

**A pushed tag is never moved.** Three numbers have been burned, for three different reasons, and
each is worth knowing because they fail at different points of the run:

- **0.2.10** got as far as publishing npm and Docker, then failed the signed macOS build. The tag
  existed, the packages were public, the Release page was not. Shipped again as 0.2.11.
- **0.2.12** failed in the *first* job, `Publish npm packages`, at its build step — so nothing
  reached npm, Docker or a Release page at all. Shipped again as 0.2.13.

- **0.2.14** failed in `Publish npm packages` at its *test* step. The job stamps the tag's version
  into every package it publishes, the sandbox backends included (they sit on their own line at
  0.2.3 in the repo), but not into the server's embedded index of those backends
  (`library/plugin/src/builtin-index.json`), and `plugin-registry.test.ts` compares the two.
  CI never stamped, so it was green. Nothing was published; shipped again as 0.2.15.

A `release/**` branch proves the signed matrix before the tag exists, which is what 0.2.10 bought.
0.2.12 bought the rest: **CI has to walk the publishing path too**, because the release workflow
building differently from CI is a break that cannot appear until after the tag.

### What 0.2.12 actually hit

Two bugs, and the second is the one to remember:

1. The release job built a hand-written list of four packages with **bare `--filter`**. CI's setup
   action uses `<pkg>...` — pnpm for "the package *and its dependencies*" — so CI built
   `packages/hmr` transitively and was green, while the release job built `penguin-server` alone
   and its esbuild could not resolve the dependency. Three characters apart, and only the tag side
   was wrong. The job now runs `pnpm -r build`, so there is no list to fall out of.
2. `penguin-server` took the **private** `packages/hmr` as a runtime `dependency`. `pnpm publish`
   rewrites `workspace:*` to the dependency's current version, so the published manifest would have
   named a version npm has never seen and `npm install` would have failed with E404 — *after* a
   successful publish. tsup bundles it (`noExternal`), so it was never needed at runtime and
   belongs in `devDependencies`. `scripts/check-publishable.mjs` now fails CI on that shape; the
   `npm packaging` job also packs each publishable package with `npm pack --dry-run`.

The lesson under both: **a green CI that builds differently from the release proves nothing about
the release.** When the two diverge, the divergence is the defect.

Since 0.2.15 the npm job's stamping and its test suites live in `scripts/release-npm.sh`, and CI's
`npm packaging` job runs that same script on every pull request — stamp with the repo's version,
build, run the suites — so the tree the release tests is one CI already tested. A file that copies a
package's version is stamped there too; add any new one to the script, not to the workflow.

### The npm job's suites run without the docs bundle

CI's `npm packaging` job runs only `release-npm.sh test-smoke`; the full suites run in the test
jobs, which build with `PENGUIN_BUILD_JS_ONLY=1` and so build no docs bundle. The npm job runs them
after a full `pnpm -r build`, which puts the bundle in `packages/server/dist/docs-bundle` and
`packages/docs/references/dist/docs-bundle` — exactly where a source checkout's server looks. With
it present, every test server starts the background `$PENGUIN_HOME/docs` sync
([#2055](https://github.com/Prism-Shadow/penguin-harness/pull/2055)) and leaves it writing past
dispose, so the tests that delete or measure their data root race it. 0.2.22's npm
job failed that way on all three attempts: four `hmr-host` teardowns with ENOTEMPTY under
`docs/reference/interfaces`, and `storage.test.ts` counting ~124 KB of docs under "other".

So the workflow moves both bundle directories aside for `release-npm.sh test` and back before
publishing, and fails if the server package lost its bundle. That is the condition the release's
own `validate` gate already tested every suite in, not a narrower one. The release workflow is
read from the dispatching ref while the scripts come from the tag, so this lives in `release.yml`,
where a dispatch of main's workflow applies it to an unmoved tag: that is how 0.2.22 reached npm.

A dispatch for a tag whose Release exists skips `validate`, `desktop` and `release`, but reruns
`mirror-oss` (idempotent: identical objects are skipped), both npm jobs (versions already on npm
are skipped) and `docker`, which rebuilds and pushes the version's image again — a new digest under
the same tag, since the build is not reproducible byte for byte. When the image was already pushed,
dispatch with `-f docker=false`.

### A package npm has never seen cannot be published by the release

npm's trusted publishing is configured **per package**. A name that does not exist yet has no
configuration, so the OIDC token exchange 404s, and the release job carries no fallback credential
— the first publish of a new name needs a person with npm rights, done once, before the tag.

0.2.13 cost a run to learn this: company mode brought `@penguinharness/agent-company`, plugins
publish in directory order, it sorts first, and the job died on it before `core`, `server` or `cli`
were reached.

`node scripts/check-publishable.mjs --registry` lists the names that need it; the `npm packaging`
CI job runs it on every pull request and warns. **Read that warning before tagging.**

### First publish of a new name

Done by a maintainer whose npm account may create packages in the name's scope, on their own
machine (Node >= 24, pnpm), with a one-off granular token revoked afterwards. CI carries no such
credential, by design.

1. A clean checkout of `main` at the commit that brings the name: `pnpm install --frozen-lockfile`,
   then `pnpm -r build` (the bwrap build fetches its binaries from conda-forge).
2. Copy the root `LICENSE` into the package's directory, as the release does.
3. `pnpm --filter <name> publish --access public --no-git-checks` — never `npm publish`, which
   leaves `workspace:*` unrewritten. It publishes the version the manifest carries; the next tag
   publishes the release's version over it.
4. On npmjs.com, the package's settings → Trusted Publisher: GitHub Actions,
   `Prism-Shadow/penguin-harness`, workflow `release.yml`, environment `npm`.
5. Before the tag: `node scripts/check-publishable.mjs --registry --strict` passes.

A name that is not ready to be public is marked `"private": true` instead. The release skips it,
and `check-publishable.mjs` fails if a published package depends on it.

## The runner image is a build input

`ubuntu-latest` is a label, and it moves. node-pty publishes prebuilt bindings for darwin and
win32 only, so on Linux its binding is compiled when it is installed, against the installing
machine's glibc — and the release used to ship the copy its runner compiled. Through 0.2.18 that
runner was Ubuntu 24.04 and the binding needed GLIBC_2.34. For 0.2.19 the label had become Ubuntu
26.04, whose glibc 2.42 versions `cfsetispeed` and `cfsetospeed` anew, and the binding needed
GLIBC_2.42: every terminal on a Linux machine with an older glibc failed with "version
`GLIBC_2.42' not found" ([#1900](https://github.com/Prism-Shadow/penguin-harness/issues/1900)).
0.2.19 and 0.2.20 shipped it, and nothing failed, because every runner that built or tested it had
that glibc. The desktop's install image was the other half: packed on macOS, it carried no Linux
binding at all.

Since then:

- `scripts/build-linux-pty.sh` builds both Linux bindings in a pinned
  `quay.io/pypa/manylinux_2_28_<machine>` image (glibc 2.28, the floor nodejs.org's Node 24
  needs), once per run, through `.github/workflows/linux-pty.yml`.
- Every job that packs node-pty stages them first (`scripts/stage-linux-pty.mjs`): into
  `prebuilds/linux-x64` and `prebuilds/linux-arm64`, and in place of the runner-built
  `build/Release` binding — before the carried store, the install image or `lib/` is packed.
- `scripts/check-native-glibc.mjs` reads what ships — the payload tarballs, the carried store, the
  desktop's `dist/` and plugins — and fails the release, the desktop build and CI's npm packaging
  when a Linux `*.node` needs glibc newer than 2.28, or when a carrier lacks either binding.

The Windows image moves too. From the 2026-12-12 nightly on, `windows-latest`'s Git Bash had no
`unzip`, and the desktop build's MinGit step failed with exit 127; the release's desktop job calls
that same workflow, so a tag would have lost its number there. 0.2.23 unpacks MinGit with
Windows' own `C:\Windows\System32\tar.exe` and checks `usr/bin/sh.exe` afterwards. Read the last
nightly `desktop-build.yml` per platform before branching, not only the macOS signing leg.

So: check the property that matters on the artifact itself, never by its passing on a runner that
happens to satisfy it. A new native dependency goes through the same check. Raising the floor is
a decision with three places to move together: `GLIBC_FLOOR` in the check, the manylinux image in
the build script, and `TERMINAL_GLIBC` in `packages/server/src/machines/diagnose.ts`.

## Order

1. Branch `release/<version>` off `main`, in a worktree.
2. Prepare everything below and push the branch. `desktop-build.yml` runs the full signed
   matrix on any push to `release/**` — that is the point of the branch.
3. Open the PR, `release: <version> — <one line>`. Its `ci` tests on Linux only, as every pull
   request's does since [#2082](https://github.com/Prism-Shadow/penguin-harness/pull/2082), while
   the tag's `validate` job runs the same workflow on Linux, macOS and Windows. So run that
   matrix on the branch too, right after the push: `gh workflow run ci.yml --ref
   release/<version> -f platforms=all`. A macOS or Windows failure found there costs a push;
   found in `validate`, it costs the version number. Merge when the signed matrix, `ci` and that
   run are green.
4. Tag `v<version>` on the merge commit. `release.yml` reads
   `changelog/<version>/RELEASE.md` **out of the tag's own checkout** — a RELEASE.md added
   afterwards never reaches the Release page.

## Release candidates

A candidate is a version people can install to test before the release: `v0.3.0-rc.1`, then
`-rc.2` and so on. It is worth its cost for a large release: its tag runs the whole pipeline,
signed builds included, so it takes as long as a release. Preparing one is optional; the
rehearsal on the release branch stays either way.

**Candidates start with [#2414](https://github.com/Prism-Shadow/penguin-harness/pull/2414).** A tag
runs the workflow of its own commit, and the one before that change knows no candidates: it would
publish `v0.3.0-rc.1` as the latest release, to everyone, on GitHub, npm and the mirror. So a branch
cut earlier takes `main` first. Check it on the commit to be tagged:

```sh
git cat-file -e HEAD:scripts/publish-candidate-release.mjs && echo "may carry a candidate"
```

1. Work on `release/<version>`, the branch of step 1 above. `main` never carries a candidate's
   version, or every build of it would call itself one.
2. Raise every version that release preparation raises (see "What changes") to `<version>-rc.<N>`,
   and core's `VERSION`. That is all: no changelog rename, `RELEASE.md`, `CHANGELOG.md` line,
   release-notes entry or blog post. Those are the release's.
3. Push, and wait for the same three checks as for a release: the signed matrix, `ci`, and `ci` on
   all platforms.
4. Tag that commit `v<version>-rc.<N>` and push the tag. The version guard holds for it as for a
   release, and `check-release` refuses any other pre-release name before a job builds.
5. Fixes go to `main` first and reach the branch by merging `main` into it. Then the next number.

**A candidate's tag is never moved either.** One that fails takes the next number, which costs
nothing: candidates and the release's own number are independent. A job that failed for its runner
is rerun on the same tag.

What the workflow does differently is in the header of `release.yml`: a GitHub pre-release, npm's
`rc` tag and the mirror's `releases/rc.json`. Three things to know:

- **The GitHub Release is a draft until it is complete.** The last step of the `release` job
  publishes it once every file is attached. When the job fails before that, re-run it: it fills the
  same draft. When the candidate is already public and something after it failed, dispatch the
  workflow with the tag, which skips the build.
- **The mirror's pointer may fail with a warning.** Whether the workflow's cloud role may write
  `releases/rc.json` is not known before the first candidate. Without it nothing else fails, and
  people on a candidate hear of the next one from GitHub.
- **A plugin with its own version is published for good.** npm gets Computer Use under `rc`, at the
  version the release will carry, so a later change to it needs the next version. The release then
  finds it on npm and warns that npm's `latest` of it still names the old one; a maintainer moves it
  with the command in that warning. The plugin's file also holds a piece of core, which
  `check-plugin-versions.mjs` does not see: before any tag, look at the "npm packaging" job of the
  branch's CI, and raise the plugin's version if it warns that npm has it with other bytes.

Afterwards, check that nothing released moved:

```sh
gh release view --repo Prism-Shadow/penguin-harness --json tagName   # still the last release
npm view @prismshadow/penguin-cli dist-tags                          # latest: the last release, rc: this one
curl -s https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/latest.json
```

Who is offered what is one rule, `packages/core/src/internal/release-offer.ts`: a running release is
offered releases, a running candidate the newest release and else the newest candidate. The CLI, the
server and the desktop shell all ask it. For the release itself, run release preparation on the same
branch as usual; it replaces the `-rc.<N>` versions.

## Keep the signed macOS build off the critical path

The Apple-signed and notarized macOS build is the longest job in both runs that matter, and it runs
twice per release: once on the `release/<version>` push (`desktop-build.yml`), once from the tag
(`release.yml`). 0.2.20's tag run spent 75 minutes in it; 0.2.21's spent 78, inside a 4 h 54 min
run — validate about 1 h 15 min, `Publish npm packages` 14 min, the signed macOS build 78 min, the
`release` job 14 min, then the Docker image 80 min. What users wait for is the installers: the
Release page, with every installer on it, appears when the `release` job ends (about 3 h 20 min
into 0.2.21's run). The Docker image builds after that and delays nothing a desktop user sees, so
its length is not worth optimising. Plan the day around the two signed builds:

- **Before branching, check what the tag will need.** `node scripts/check-publishable.mjs
  --registry --strict` passes (no npm name the release has never published), `npm view
  @prismshadow/penguin-cli dist-tags.latest` shows the previous release, and the last nightly
  `desktop-build.yml` run on `main` signed successfully. A nightly macOS job *cancelled* by a newer
  push to `main` is not a signing failure; one that failed in a signing or notarization step is,
  and it fails the release the same way.
- **Push `release/<version>` once, complete.** Every push to `release/**` restarts the full signed
  matrix, and the workflow has no path filter, so a prose-only follow-up costs another 75–80
  minutes before the PR may merge. Finish the changelog fold, the version bump, `RELEASE.md`, the
  release-notes entry and the blog post first; take the screenshots against a local build; then
  push the branch. Push again only to fix something the matrix or `ci` found.
- **Work while it signs.** Polish prose, review the blog pages, or prepare the next change during
  the matrix; wait on the run with one long watcher (`gh run watch <id>`), not short polls.
- **Tag as soon as the release PR merges**, on the merge commit. The tag run repeats the signed
  build; nothing in it can be pre-warmed from the branch run.
- **When a job fails, rerun only that job** (`gh run rerun <id> --failed`). npm publishing and the
  OSS mirror are idempotent, and a re-run on the same tag skips what already exists. Re-running the
  whole workflow repeats the signed build for nothing, and moving the tag is never an option (see
  above).

## What changes

| Path | Change |
| --- | --- |
| `changelog/unreleased/` | `git mv` to `changelog/<version>/`. Nothing else moves; released folders are frozen. |
| `changelog/<version>/RELEASE.md` | New. The Release body, verbatim. Shape below. |
| `CHANGELOG.md`, `CHANGELOG.zh.md` | One line at the top, linking `changelog/<version>/`. |
| `packages/web/src/lib/release-notes-data.ts` | One entry at the top: the version, the release line's date, and 2–5 short user-facing lines in zh and in en (App Store "What's New" register, no internal names). The App info dialog renders it; it is edited here and nowhere else. |
| `package.json`, `packages/*/package.json`, `library/*/package.json`, `plugins/*/package.json` | Version, in lockstep, except the plugins in `scripts/lib/own-version-plugins.mjs`. |
| `packages/core/src/internal/version.ts` | `export const VERSION`. |
| `library/plugin/src/builtin-market.json` | Refreshed from the community repository's `main` (`Prism-Shadow/penguin-harness-community`, a fresh checkout): `node scripts/sync-market-assets.mjs <community checkout>` copies `assets/plugins/market.json` over `builtin-market.json`, dropping each plugin's legacy `cover` (ignored by the server; see `changelog/0.2.22/2026-12-08-backward-compatibility.md`) and keeping its `coverShot`, the opt-in screenshot cover. Then `pnpm exec prettier --write library/plugin/src/builtin-market.json`, so only the formatting differs. The server answers with this copy until the published document arrives; the landing site falls back to it. Run the server's `plugin-market.test.ts` afterwards: a copy the server refuses fails it. No picture ships: covers are drawn by the page unless an entry names a `coverShot`, and the server fetches icons and screenshots. The copy is the community document's: a `coverShot` set only here is lost on the next sync, so set it in the community document. |
| `packages/landing/content/blog/penguinharness-<v-with-dashes>.{en,zh}.md` | The post pair. |

**Anything whose version already differs is a decision, not a sweep.** Bump what sits on the
previous release's number without thinking about it. For the rest, decide and record the decision
in the PR body:

- `plugins/sandbox-*` track their own line deliberately — leave them. The release stamps the
  tag's version on them when it publishes, as on every plugin but the next case.
  So their npm version is the release's, never the manifest's: a fix in `sandbox-bwrap` ships
  as `@penguinharness/sandbox-bwrap@<release>` (0.2.23, not 0.2.4), and an advisory names that.
- A plugin listed in `scripts/lib/own-version-plugins.mjs` (`computer-use`) carries its own
  version — leave it. The stamp and the npm chain skip it; the npm job packs and
  publishes it before that chain, since the server and the CLI ask for it at an exact version, and
  the release job attaches the same tarball to the Release (`scripts/pack-own-plugins.mjs`), which
  `publish-own-plugins` compares with npm's. Both publish only while the repository variable
  `NPM_TRUSTED_PUBLISHING` is `true`. Its version moves in the
  pull request that changes the package (`check-plugin-versions.mjs`), never at release.
- An external built-in plugin (a `@penguinharness/*` package from another repository, pinned in
  `packages/server`, `packages/cli` and `packages/desktop`; `plugins/README.md`) is not on the
  release's line at all. The stamp and `check-plugin-versions.mjs` leave it alone and the release
  publishes nothing for it; its version moves only through a pin-raising pull request after its
  own release is registered in the plugin index. The pin takes one of two forms, and the pull
  request follows it:
  - a GitHub Release asset URL in `devDependencies`, what the RSI toolkits and
    `@penguinharness/rsi-workbench` use: change the URL in each host that pins it and run
    `pnpm install`. pnpm's `minimumReleaseAge` reads a registry version's publish time, which a URL
    does not have, so this form needs no `minimumReleaseAgeExclude` entry;
  - an exact npm version in `dependencies`: change the three versions, move its
    `<name>@<version>` entry in `minimumReleaseAgeExclude` (`pnpm-workspace.yaml`) to the new
    version, and run `pnpm install`.

  The build fetches its locked tarball, so a release run needs GitHub or npm (or the index's
  github channel) the way it needs the registry for the native dependencies.
- A package created mid-cycle at whatever number its author typed is the other case. `packages/hmr`
  arrived from #656 at 0.2.9 and was pulled into lockstep at 0.2.12: it is `private: true` and never
  published, so nothing ships wrong either way, and a package inside `packages/*` sitting three
  releases behind is a puzzle for the next reader.

What is not acceptable is a blanket bump that catches one of these silently.

The lockfile does not record workspace versions, so a pure version bump leaves `pnpm-lock.yaml`
alone. If it moves, something else moved with it — find out what.

Renaming the changelog folder breaks any path citation into `changelog/unreleased/`. Grep for it;
code comments cite that folder when they describe a compatibility shim's expiry, and a shim whose
deadline was "one release after this ships" can now name the release.

## RELEASE.md

One lead paragraph saying what this release is, then `## Install`, `## Highlights`,
`## Notable in this release`, `## Requirements`. The Install block is boilerplate — lift it from
the previous release and change the version.

Images here are **raw `raw.githubusercontent.com` URLs**, because a GitHub Release body has no
renderer. This is the exact opposite of the blog rule below. Getting them the wrong way round
produces a Release page of broken images or a blog of unrewritable links.

## The blog post

A pair under `packages/landing/content/blog/`, `title` / `date` / `category: news` / `excerpt`
frontmatter, one lead paragraph, then a `##` section per highlight with its screenshot, then
`## Also in this release` and `## Upgrading`. `## Upgrading` is the one section a reader acts on:
migrations that need a restart, plugins that must be installed on existing Agents, renamed flags,
routes that moved. Say what breaks and what to do, one bullet each.

Images follow `reference/authoring.md`'s host, path and language-suffix rule; a release's
screenshots are named `penguinharness-<v-with-dashes>-<feature>-<lang>.png`.

## Screenshots

Capture follows `reference/authoring.md`'s rule ("Blog posts, and where their images live"); the
release's filenames are in "The blog post" above.

## Polishing the prose

Apply [`penguin-harness-writing`](../../penguin-harness-writing/SKILL.md) to the announcement
and the release post. Revise them yourself. Lead each section with what changed and follow
with what a developer needs to do. Keep flags, paths, limits, defaults and versions exact.

When polishing, preserve the language, heading levels and order, lists, code fences, links,
image paths and alt text. Check each factual clause against the source. Dropping “only” from
“produces only the CEO” changes the promise even though all the names survived.

Compare identifiers and link targets before reading for voice.

```sh
comm -23 <(grep -oP '`[^`]+`' before.md | sort -u) <(grep -oP '`[^`]+`' after.md | sort -u)
comm -23 <(grep -oP '\]\([^)]+\)' before.md | sort -u) <(grep -oP '\]\([^)]+\)' after.md | sort -u)
```

**Count each structure class on its own line, never summed.** A combined
`grep -c '^## \|^- '` hid thirteen destroyed bullets behind an unchanged total. Compare `^## `,
`^- `, '^```' and `^!\[` separately.

Those checks catch identifiers, links and shape. They do not catch a dropped clause, which is why
the last pass is a human one.

## Two traps

**`format:check` cannot see any of this.** `.prettierignore` excludes `*.md` repo-wide, so prettier
is silent on every changelog entry, every RELEASE.md and every blog post. Its passing says nothing
about the work you just did; check the Markdown by reading it.

**Release prep is the last moment to fix a changelog entry's metadata**, because the folder freezes
on release. Before renaming `unreleased/`, sweep the whole batch: every entry has a `PR` field,
every `Type` is one of the four the README allows, no bare `#N` survives in prose (it does not
render as a link), and an entry amended by later PRs cites all of them. Over one release that swept
up seven missing `PR` fields, four out-of-set `Type` values and two bare `#N`.

One asymmetry to know while doing it: the metadata block is English on both sides of a pair, **except
the `Breaking` reason, which is prose and is translated**. The two blocks are otherwise byte-identical.

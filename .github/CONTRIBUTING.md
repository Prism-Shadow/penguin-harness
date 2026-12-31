# Contributing to PenguinHarness

[中文版](CONTRIBUTING.zh.md)

Thanks for helping build PenguinHarness! This guide covers the workspace setup, daily
commands, quality gates, and the repo's working rules.

Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md). A security
problem does not go in a public issue — the [security policy](SECURITY.md) says where to
send it instead.

## Prerequisites

- Node >= 24
- pnpm 11 (`corepack enable` or `npm install -g pnpm`)

## Setup and daily commands

```bash
pnpm install
pnpm build       # build first: core's exports point at dist/

pnpm dev         # backend + web app together (prefixed logs, deps built once)
pnpm dev:server  # backend at 127.0.0.1:7368 (not the installed server's 7364)
pnpm dev:web     # web app (Vite) at 127.0.0.1:7365, /api proxied to 7368
pnpm dev:docs    # docs site (Vite) at 127.0.0.1:7367
pnpm dev:landing # landing page (Vite) at 127.0.0.1:7366
pnpm penguin ... # CLI from source; `penguin web` serves at 127.0.0.1:7369
pnpm desktop     # desktop app from source (builds everything first, then Electron)

BASE_PATH=/ pnpm build:site   # assemble landing + docs + gallery exactly like the Pages deploy
```

Every dev command runs `scripts/dev-prebuild.mjs` first, which (behind a lock that
serializes concurrent invocations) **keeps `pnpm install` current automatically** — a
fresh clone or a pulled lockfile change installs before starting, and an up-to-date tree
pays nothing (the lockfile hash is stamped) — then prebuilds the workspace deps (skills,
core) with back-to-back builds deduped: starting `dev:server` and `dev:web` at the same
time (or just `pnpm dev`) installs and builds exactly once. When that build changes
skills/core output, the prestep also clears the web app's Vite dep cache
(`packages/web/node_modules/.vite`), which is keyed by lockfile/config only and would
otherwise keep serving the browser the previous core. `dev:docs` / `dev:landing`
run the install check only (`--install-only`).

The prestep builds `packages/cli`: the build generates the command tables the CLI reads and
leaves a built CLI to fall back to. The dev server writes a launcher in the data root's `bin/`
directory and puts that directory first on the PATH of its Agents and terminals. Because the
server runs from TypeScript source, the launcher prefers `packages/cli/src/penguin.ts` with the
checkout's `tsx` loader, so the next CLI invocation picks up edits under `packages/cli/src`
without restarting the server; code the CLI imports from `packages/server` or `packages/core`
still comes from their builds. If you add a command or change its `contributes` entry, run
`pnpm --filter @prismshadow/penguin-cli gen:ifaces` to refresh the generated command tables
before the next invocation. If source execution is unavailable, the launcher uses
`packages/cli/dist/penguin.js`. A built server prefers that same built CLI; after editing the
CLI for one, run `pnpm --filter @prismshadow/penguin-cli build`.

One rule when bypassing the dev commands: **rebuild skills/core through pnpm, in that
order** (`pnpm build`, or restart `pnpm dev`) — the workspace uses injected dependencies
(`injectWorkspacePackages` in pnpm-workspace.yaml), so web/server consume snapshot copies
that only re-sync when the package's `build` script runs via pnpm
(`syncInjectedDepsAfterScripts`). A bare `npx tsup` in packages/core updates
`packages/core/dist` but leaves those snapshots — and any already-populated Vite dep
cache — on the old build; if a running dev web app still serves stale core after a manual
rebuild, delete `packages/web/node_modules/.vite` and restart.

Plugins are the exception to the snapshot rule: in a workspace checkout the library's loader
reads the repo's `plugins/<name>/` directories directly, not pnpm's injected copies, so an edit
to a plugin's files — a changed SKILL.md, a changed hook script — is live in `pnpm dev` and in
the test suites at once. What a plugin declares (its card, its skills, its hook commands, its
MCP servers) lives in its `src/index.ts` and reaches the loader through the `ifaces.json` the
plugin's `build` writes: `pnpm -r build` builds every plugin and `pnpm dev` builds the content
plugins first, and after changing a declaration you run that plugin's `build` again. A plugin's
own version is its npm version (`package.json`, bumped by the release); a plugin listed in
`scripts/lib/own-version-plugins.mjs` (Computer Use) carries its own version instead, which you
raise in its `package.json` whenever anything it is built or packed from changes. The date versions
(`YYYY.MM.DD.N`) sit on the parts an install writes into an Agent. Any change under
`skills/<name>/` must raise that skill's `version` in its SKILL.md frontmatter, and any change
to the hook scripts or to the commands of the hooks contribution in `src/index.ts` must raise
that contribution's `version`: those versions are how installed copies learn they are behind,
and CI fails a pull request that changed a part without raising it
(`scripts/check-plugin-versions.mjs`).

Dev entry points that touch data default to separate data roots, kept apart from the
installed CLI/server's `~/.penguin/data` — hacking on the repo never mixes state with
your real agents. `pnpm dev`, `pnpm dev:server` and `pnpm desktop` share
`~/.penguin/dev-data`; `pnpm penguin` takes its own `~/.penguin/dev-data-cli`, because a
data root admits one server at a time (`<root>/server.lock`) and the dev CLI's
`penguin web` is exactly the harness that then asks an Agent to run `pnpm dev` — on a
shared root that Agent's `dev:server` would refuse to start, blocked by the harness's
own lock (the same coexistence that already gives it port 7369, see
`packages/core/src/internal/ports.ts`). To aim a dev CLI command at the `pnpm dev`
dataset anyway, say so per command — `PENGUIN_HOME=~/.penguin/dev-data pnpm penguin ...`,
or `--root` where the subcommand takes it. Need a different root?
Pass `PENGUIN_HOME` inline, for the single
command that needs it (`PENGUIN_HOME=~/.penguin/dev-data-<topic> pnpm dev`) — never export
it into your shell: those defaults apply only when the variable is unset or empty
(`scripts/run-with-env.mjs`), so an exported value silently wins over all of them, and an
exported `PENGUIN_HOME=~/.penguin/data` puts `pnpm dev:server` on the release/CLI root
where a running desktop app already holds the lock. The desktop dev shell isolates one
step further: an unpackaged run takes a dev-suffixed app identity (`PenguinHarness-Dev`)
with its own userData directory, single-instance lock, and sticky port, and defaults to
`~/.penguin/dev-data` even when launched without the env var
(`pnpm --dir packages/desktop start`) — so it runs side by side with an installed release
build, with neither instance seeing the other. Every dev-profile launch prints which pair
it picked: `[shell] dev instance '<name>' on data root <root>`.

That dev profile is a switch, not a property of being unpackaged: an installed release
build launched with `--dev` (a second shortcut whose target ends in `--dev`, or
`PenguinHarness.exe --dev`) takes the same dev identity and `~/.penguin/dev-data`, so one
installation runs twice side by side — the release instance on your real data and a
second one on a scratch root — without a checkout. It runs the release's own code, so it
is a way to try the app against separate data, not a way to see uncommitted changes. A
`--dev` instance does not update itself and does not repair the `penguin` command link;
both belong to the one installation the two instances share, and the release instance
does them. The profile also reaches other machines: the shell passes it to its server as
`PENGUIN_PROFILE`, and the Machines page then works with the machine's installation for
that profile — `~/.penguin-dev` on port 7371 for dev, beside the release one — so a dev
instance never touches the release server someone is using there
(`packages/server/src/machines/layout.ts`).

Two one-time moves came with that split. A bare `pnpm --dir packages/desktop start` used
to run on `~/.penguin/data` (the release/CLI root) and now runs on `~/.penguin/dev-data`,
so sessions made that way are no longer in the window — run it with
`PENGUIN_HOME=~/.penguin/data` to work against the release root on purpose. And the dev
shell's userData directory moved with its name, taking the Chromium profile along, so the
window's origin-scoped preferences (theme, language, layout) and its remembered port
start fresh once. Note the identity is one fixed name, not one per checkout: two working
copies both running the desktop shell still share it, and the second launch focuses the
first one's window instead of opening its own — a distinct `PENGUIN_HOME` does not change
that, because it moves the data root, not the identity.

Copy `.env.example` to `.env` for model credentials in development.

## Repo layout

A pnpm monorepo (TypeScript, Node >= 24). One install ships four layers that share a
single data directory (`~/.penguin/data`) and a single message format (AMSP records):

| Package                                   | Name                          | Role                                                                                                    |
| ----------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`packages/core`](../packages/core)       | `@prismshadow/penguin-core`   | SDK & engine: ReAct loop, LLM/Environment interface contracts, Agent State, Trace                       |
| [`packages/cli`](../packages/cli)         | `@prismshadow/penguin-cli`    | The `penguin` command: REPL, one-shot runs, model & vault config, service launcher                      |
| [`packages/server`](../packages/server)   | `@prismshadow/penguin-server` | Web backend: HTTP API + SSE streaming, multi-user auth, Project authorization, usage stats              |
| [`packages/amsp`](../packages/amsp) | `@prismshadow/amsp` | AMSP records (their types, guards, builders and markers, which core re-exports), the Agent API's wire types, and a zero-dependency client for Node and browsers |
| [`packages/a2ui`](../packages/a2ui) | `@prismshadow/a2ui` | The A2UI grammar of a reply's rich blocks (catalog, validation, scoring, text fallback, fill texts), with no dependencies: the Web App's components, the CLI, the messaging bridge and the a2ui Skill's checker share it |
| [`packages/web`](../packages/web)         | `@prismshadow/penguin-web`    | Web App: multi-session chat, Agent/skill/model management, Trace observability, evaluation center       |
| [`plugins/*`](../plugins) | `@penguinharness/<name>` | The built-in plugins, one npm package each (`plugins/<name>` is `@penguinharness/<name>`): Agent plugins — skills (software development, model development, agent development/tuning, …) and session hooks (goal mode, skill summaries) — which `packages/core` depends on and loads; and server plugins a Project asks for on the Plugins page (its `[plugins]` table), such as the sandbox backends |
| [`packages/landing`](../packages/landing) | —                             | Product landing page (this repo's website)                                                              |
| [`packages/docs`](../packages/docs)       | —                             | Documentation site (bilingual, deployed under `/docs/`)                                                 |
| [`packages/browser-extension`](../packages/browser-extension) | — | PenguinHarness Browser: the Chrome extension through which the server drives the tabs a user hands it (released as a zip) |

Responsibilities split by source of truth: the **SDK** owns protocol and execution
(message parsing, the agent loop, tools), the **Server** owns the multi-user runtime
(auth, SSE streaming, scheduled tasks), and the **file layer** under `~/.penguin/data`
owns everything editable and recorded (prompts, Skills, secrets, Traces). The full map
is in [Architecture → Division of responsibilities](https://penguin.ooo/docs/architecture).

## Quality gates

PRs and pushes to `main` use pnpm's dependency graph to select changed packages and
their downstream consumers. CI builds their dependencies, then runs typechecks and tests,
on Linux only. macOS and Windows run in the nightly workflow (the whole workspace on all
three platforms) and before every release; browser and site suites run there only in that
full pass. A PR that touches OS-sensitive input — the plan job's summary says so — can run
macOS and Windows before merging, with the `ci:full` label or
`gh workflow run ci.yml --ref <branch> -f platforms=all`. The label runs once, when it is
added, against the PR's head at that moment; after new commits, remove it and add it again (or
run the `gh workflow run` command) to test the new head. Changes to shared build scripts,
the lockfile or unclassified inputs select the whole workspace. The plan job lists the
selection and its reason. A failing scheduled nightly run opens a `nightly-failure` issue with
its failed jobs, their OS and first error lines; later failing runs comment on that issue and the
next green run closes it. Jobs that never got a hosted runner are listed as runner capacity, not as
failures.

The Linux test jobs share one build. The `build` job makes it, each package filed under a hash of
everything its build reads, and hands it to the others. On a PR it starts from what the last push
to `main` left and builds only what changed; `main`, the nightly run and releases build everything
they test. A build script that reads a file outside its package and its dependencies needs an
entry in `READS` or `READS_BESIDE` of `scripts/ci-build-cache.mjs`, or a PR that changes only that
file is tested with an old build.

Core, server and web tests collect branch and line coverage during their Linux run; each
shard uploads LCOV and JSON summaries. There is no arbitrary coverage threshold. Add
behavioral regression tests for changed branches, including failures and forbidden side effects.

The browser smoke suite runs against the real server and a local mock LLM on app changes,
including fork PRs. It checks authentication, approval before command execution, reload
recovery and follow-up messages. Packaging checks retain stamped version/plugin-index,
installer and bundled-CLI regressions. Unpacked Electron artifacts are uploaded only on
manual CI runs.

New releases run the complete three-platform CI workflow against the release ref before
any publishing job starts. Existing immutable releases can still retry their publishers
and mirrors. A manual CI run defaults to full validation. Keep the aggregate `ci` job
required in branch protection: it rejects failed, missing and unexpectedly skipped jobs.

Use the package's narrow checks while developing; these commands run the complete local suites:

```bash
pnpm format:check   # prettier
pnpm typecheck
pnpm test           # unit suites for every package
```

Working on this repo with a coding agent: [`.agents/skills/penguin-harness-dev/`](../.agents/skills/penguin-harness-dev/SKILL.md)
collects the conventions that are easy to get wrong from the outside — the two-repo symlink
layout, the CI-parity chain, the record-and-ship contract, the model catalog's pricing rules,
and the seams that are intentional. For design RFCs and changelogs, always use the bundled
[ArtificialSpectrum (`artspec`)](https://github.com/Prism-Shadow/artspec) skills
[`.agents/skills/artspec-rfcs/`](../.agents/skills/artspec-rfcs/SKILL.md) and
[`.agents/skills/artspec-changelog/`](../.agents/skills/artspec-changelog/SKILL.md). `.claude`
is a symlink to `.agents`, so a Claude Code session and any other agent read the same directory.

End-to-end suites (optional locally, slower):

```bash
npx playwright install chromium webkit                      # once
pnpm --filter @prismshadow/penguin-web test:e2e      # browser e2e against a mock LLM
pnpm --filter @prismshadow/penguin-web test:e2e smoke.spec.mjs project-switch.spec.mjs sticky-rows.spec.mjs  # what CI runs
pnpm test:e2e                                        # core live-model e2e, needs DEEPSEEK_API_KEY
```

## Working rules

- **English is the repository's working language** — code, comments, error/log messages,
  test names and fixtures, package metadata, and developer docs. Chinese appears only
  where it is the content itself: zh i18n catalogs and fields (`strings.ts` dictionaries,
  CLI `i18n.ts`, `titleZh`, `short_description_zh`), `*.zh.md` documents, and test
  literals that assert zh i18n output or exercise CJK-specific behavior.
- **Every change ships with a changelog entry, in both languages**: add
  `changelog/unreleased/YYYY-MM-DD-<semantic-id>.md` plus its `.zh.md` counterpart
  (released versions' folders are frozen) — an H1 title, the `Date` / `Type` / `Scope` /
  `PR` / `Issue` / `Breaking` metadata block, the counterpart link, then a lead paragraph
  and bespoke sections. There is no index file to update. The format is documented in
  [`changelog/README.md`](../changelog/README.md). Related changes may share one entry
  file (extending its sections) instead of opening a new file per small change.
- **A release ships its own announcement**: `changelog/<version>/RELEASE.md` is published
  verbatim as the GitHub Release body. Write it during release preparation and **commit it
  before creating the tag** — the release workflow reads it from the tag's checkout, so a
  file added later never reaches the Release page. Without it the workflow falls back to
  GitHub's auto-generated notes.
- **The official image is built from source**, by `.github/workflows/docker.yml`, and
  pushed to Docker Hub `hiyouga/penguinharness` for `linux/amd64` and `linux/arm64`. A push
  to `main` that changes the image's runtime or build inputs publishes that commit as
  `latest`, the only tag a push moves. Docs, site and desktop-only source changes leave
  the image unchanged. The release workflow's `docker` job builds the tag's own source
  and publishes the exact version `X.Y.Z`. A PR touching the `Dockerfile`, `.dockerignore`,
  `docker/` or that workflow runs the same file as an amd64 smoke build. The push
  needs the `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` secrets of the `docker` GitHub Environment (whose URL is the Docker Hub repository) — the latter a
  Docker Hub access token with read/write scope on that repository — and the Docker Hub
  repository is created public on the first push.
- **Release prep bumps the repo version**: the same `release: X.Y.Z` PR that renames
  `changelog/unreleased/` also bumps the root and every workspace `package.json`
  (`packages/*` and `plugins/*`, except the plugins that carry their own version)
  `version`, plus core's `VERSION` constant (`packages/core/src/internal/version.ts`), to the release
  version. The release workflow refuses a tag push whose version does not match the
  repo's, so a forgotten bump fails before anything is published (v0.2.1 was tagged with a
  0.2.0 repo, and every dev build nagged about an update until the repo caught up).
- **The release branch proves its installers before the tag.** Name the branch
  `release/<version>`: every push to a `release/**` branch runs `desktop-build.yml` with macOS
  and Windows signing required, the same call the release workflow makes, and CI never
  exercises signing. Wait for that run on the branch's final commit before merging and
  tagging; a tag is never moved, so a failure found after it costs a version (0.2.10 was
  tagged on a green CI, lost its macOS installers to a runner-image change, and shipped again
  as 0.2.11). To re-check outside a release branch:
  `gh workflow run desktop-build.yml --ref <branch> -f require_macos_signing=true -f require_windows_signing=true`.
- **A release candidate is a tag on the release branch**: `v<version>-rc.<N>`, with every
  version in the repo raised to `<version>-rc.<N>` in a commit of `release/<version>`, never
  on `main`. The same workflow publishes it as a GitHub pre-release and under npm's `rc`
  tag; nobody on a release is offered it. It freezes no changelog folder and has no
  `RELEASE.md`. The steps are in the release guide of the
  [`penguin-harness-dev`](../.agents/skills/penguin-harness-dev/reference/release.md) skill.
- README assets under `assets/readme/` are generated — the benchmark charts from the
  landing benchmark data, and the demo screenshots via
  `node packages/landing/scripts/capture-readme-demo.mjs` (build first; needs Playwright
  chromium). Regenerate rather than hand-editing.

## Reporting a bug or proposing a feature

Open an issue from the [issue forms](https://github.com/Prism-Shadow/penguin-harness/issues/new/choose).
A bug report is worth far more with the version (`penguin version`), how PenguinHarness
was installed, the OS, and whether the problem survives a fresh data root
(`PENGUIN_HOME=/tmp/penguin-check penguin ...`) — that last one separates a code defect
from a state left behind by an earlier version. Never paste an API key, a bot token,
`system_config.yaml`, or a `.env` into an issue: the data root holds provider credentials
in plain text, and an issue is public and permanent.

Questions and usage help belong on [Discord](https://discord.gg/eFHKqqcU3D) or in the
WeChat group, not in the issue tracker.

## Design RFCs

Design documents (RFCs) for PenguinHarness live in the [`rfcs/`](../rfcs/) directory. Each RFC
describes a design decision, architectural choice, or major feature proposal, and can be developed
and reviewed independently from implementation PRs.

### When to write an RFC

Write an RFC when your proposal affects:

- Core concepts or architecture (message protocol, plugin model, session lifecycle)
- Major product behavior or user-facing changes
- Integration of new subsystems or external dependencies
- Significant changes to existing design decisions

For smaller tasks (bug fixes, minor refactors, performance optimizations), an RFC is not needed.

### RFC workflow

1. **Create an RFC document** using the template at [`rfcs/TEMPLATE.md`](../rfcs/TEMPLATE.md).
   Choose the next available RFC number (listed in [`rfcs/README.md`](../rfcs/README.md)) and name
   your file `PRFC-NNNN-your-slug.md`. Every RFC is a pair: the English document and its Chinese
   counterpart `PRFC-NNNN-your-slug.zh.md`, carrying the same sections, each linking the other at
   the top.

2. **Submit an RFC PR** to this repository, adding your document under `rfcs/`. The RFC is
   reviewed before any implementation begins — design and code reviews are separate. The PR is
   labeled `request-for-comments` automatically.

3. **Implementation PRs reference the RFC** — link the RFC in your implementation PR description
   so reviewers have design context, and do not write PR links into the RFC's header. RFC and
   implementation merge independently: an RFC can be approved while implementation is still in
   draft, or vice versa.

4. **Modify an approved RFC carefully**: once an RFC lands, changes should be rare. If you must change
   its body, raise the version number (e.g., `v1.0.0` → `v2.0.0`) and document the change in a
   `## Changes` section at the end of the file. See the template for the format.

### RFC format and required sections

Every RFC must include:

- **Summary** — one-paragraph overview of the proposal
- **Motivation** — why this is needed, what problems it solves
- **Guide-level explanation** — how to think about this feature (not implementation details yet)
- **Reference-level explanation** — technical design, interactions with other systems
- **Drawbacks** — what could go wrong, what we give up
- **Rationale and alternatives** — why this design, what else was considered
- **Unresolved questions** — what will be decided during implementation or after merging
- **Changes** — every revision as a `### vX.Y.Z` heading, starting at `v1.0.0`

**Invariants** is optional ([PRFC-0022](../rfcs/PRFC-0022-rfc-invariant.md)). The header holds only
`Feature Name`, `Start Date` and optionally `Related`: the RFC page computes the current version from
`## Changes`, and the related PRs and the update time from the `request-for-comments` pull requests.

See [`rfcs/TEMPLATE.md`](../rfcs/TEMPLATE.md) for a complete example and filling guide.

### Continuous integration for RFCs

Always draft and review RFCs with the bundled [`artspec-rfcs`](../.agents/skills/artspec-rfcs/SKILL.md)
skill. Pull requests that modify `rfcs/` are checked by the reusable `artspec` workflow
(`.github/workflows/check-rfcs.yml`, configured via `artspec.config.json`; run locally with
`pnpm --filter @prismshadow/penguin-landing exec artspec check-rfcs --base origin/main`):

- Proper file naming (`PRFC-NNNN-slug.md` with its `.zh.md` pair) and no unexpected duplicate numbers
- Presence of required sections (Summary, Motivation, Reference-level explanation, Changes)
- SemVer `## Changes` versions, the same in both languages, with **at most one new SemVer entry per RFC per PR**; well-formed `## Invariants` entries
- No hand-kept header lines (`PRFC PR`, `Implementation PR`, `Rev`, provenance markers) and no new GitHub code permalinks (`/blob/`, `/tree/`, `/commit/`)
- For existing RFCs: a version bump in `## Changes` when the body is modified
- A checked `artspec-rfcs` confirmation box in the PR description

If any check fails, CI will report the error and suggest corrections.

## Pull requests

- Branch from `main`; keep PRs focused on one topic.
- New to the repository? Comment on the issue before you fix it: say that you are taking it
  and how you plan to fix it. We do not accept automated pull requests without human
  supervision. A workflow labels a pull request `AI generated` and closes it when an account
  with no history here fixes an issue someone else opened, never commented on that issue, and
  opened pull requests across many other repositories that week. If a person does stand
  behind it, a maintainer can exempt it with the `human-verified` label.
- Make sure CI is green (build, format, typecheck, tests) and describe user-visible
  changes in the PR body.
- New user-facing behavior should come with tests, and with docs updates when it changes
  documented behavior (README, docs site).
- Write the title and body in English, and list what you actually ran under a
  `## Verification` heading. The [pull request template](PULL_REQUEST_TEMPLATE.md) is
  filled in for you when you open the PR.
- Pull requests are squash-merged, so one PR lands on `main` as one commit. Merging needs
  one approving review and every review thread resolved.

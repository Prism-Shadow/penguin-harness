---
name: penguin-harness-setup
description: Use when a machine has no working PenguinHarness checkout yet, or a checkout does not install, build or start — taking a clone to an installed, built, running and tested tree on Linux, macOS or Windows, setting up a new git worktree, or finding which prerequisite is missing. Covers Node and pnpm, the compiler node-pty needs on Linux, the build, a throwaway run with a check that it answers, the first tests, and a first change seen in the running app.
---

# From clone to a running, tested checkout

Follow the steps in order; each ends with a check. Run them in one shell, on Windows in Git Bash
(it comes with Git for Windows): every command below is the same on the three systems.

## 1. What the machine needs

| Needs | Check | If it is missing |
| --- | --- | --- |
| Git | `git --version` | the system's package manager; on Windows, Git for Windows |
| Node 24 or newer | `node -v` | nodejs.org or your Node version manager |
| Linux only: Python 3, `make`, a C++ compiler | `python3 --version && make --version && c++ --version` | Debian and Ubuntu: `sudo apt-get install -y python3 make g++` |

The Linux row is for `node-pty`, which ships binaries for macOS and Windows and is compiled on
Linux while installing. Installing system packages changes the user's machine: ask first.

pnpm is pinned in the root `package.json` (`packageManager`); Corepack fetches that version:

```sh
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
corepack enable
```

`corepack enable` writes next to the `node` it belongs to. On `EACCES`/`EPERM`, or with a Node that
has no Corepack, run `npm install -g pnpm` instead; pnpm switches to the pinned version by itself. If
npm may not write there either (a Node installed for all users), keep pnpm in your home, and put it on
`PATH` in every shell you use:

```sh
npm install -g --prefix "$HOME/.local" pnpm
export PATH="$HOME/.local/bin:$PATH"
```

## 2. Clone and install

```sh
git clone https://github.com/Prism-Shadow/penguin-harness.git
cd penguin-harness
pnpm install --frozen-lockfile
```

Check: `pnpm -v` prints the version in `packageManager`. Warnings that a `penguin` bin could not be
created are expected here: the CLI is not built yet.

A new worktree (`git worktree add ../penguin-harness-wt/<topic> -b <branch> origin/main`) starts at
the `pnpm install` line; it shares no `node_modules` with the first checkout.

## 3. Build

```sh
node scripts/ci-build.mjs "@prismshadow/penguin-cli...,@prismshadow/penguin-web..."
```

Packages import each other's `dist/`, so build before testing or type checking. This builds the
CLI, the server, the Web App and all they depend on, and nothing outside the checkout changes.

Check: `node packages/cli/dist/penguin.js --version` prints the version in the root `package.json`.

`pnpm build` builds everything, the public sites too. It clones other repositories from github.com
for them and links this checkout's CLI as the global `penguin`, replacing one the user may rely
on. Run it only when the task needs a site, and say so first.

## 4. Run it on a throwaway data root

Set the two variables on the one command; never export them. `set -m` gives the run its own process
group, so stopping it also stops the servers it starts.

```sh
set -m
PENGUIN_HOME="$(mktemp -d)" PENGUIN_SEED_ADMIN_PASSWORD=penguin-setup-check pnpm dev > dev.log 2>&1 &
```

Check, once the first start has settled (it checks its own prebuild first, so allow a few
minutes):

```sh
curl --noproxy '*' -s -o /dev/null -w '%{http_code}\n' http://localhost:7365/
curl --noproxy '*' -s -o /dev/null -w '%{http_code}\n' http://localhost:7365/api/me
```

`200` is the Web App and `401` the backend asking for a sign-in. A `5xx` on the second line means
the backend is still starting; read `dev.log`. Sign in at http://localhost:7365 as `admin` with the
password above. No model key is needed for any of this.

Port 7368 in use? Another dev backend has it: add `PORT=<free port>` before `pnpm dev`, and the Web
App follows.

Leave it running for step 6. To stop it, run `kill %1` in the same shell and check that nothing answers on port 7365. From
another shell, end the `concurrently` process of this checkout instead. Then delete `dev.log` and
the directory after `Data root:` in it.

Everything else about running it (the other surfaces, their ports and data roots, sign-in links,
what looks broken and is not) is in
[`penguin-harness-manual-test`](../penguin-harness-manual-test/SKILL.md).

## 5. Test it

```sh
pnpm lint
pnpm --filter @prismshadow/penguin-core exec vitest run test/context-limits.test.ts
pnpm --filter @prismshadow/penguin-web typecheck
```

All three pass on an untouched checkout. That is enough to start working; the whole suite takes much
longer and proves nothing more about the setup.

## 6. Make one change and see it

With step 4 still running, on a new branch (`git switch -c <topic>`), change
`<title>PenguinHarness</title>` in `packages/web/index.html` to another title. Then:

```sh
curl --noproxy '*' -s http://localhost:7365/ | grep '<title>'
pnpm --filter @prismshadow/penguin-ui exec vitest run test/boot-script.test.ts
pnpm exec prettier --check packages/web/index.html
git diff
```

The first line prints the new title, and a tab opened on that address shows it. The suite is one that
reads this file, so it is the narrow check for it; for another change, the table in
`penguin-harness-dev` names yours. Undo it with `git restore packages/web/index.html`: the title is
only practice.

## When a step fails

| What you see | What it is |
| --- | --- |
| `Unsupported engine`, or a syntax error inside a script | Node is older than 24, or a new shell found another Node first on `PATH` |
| `node-gyp` errors during install on Linux | the third row of the table in step 1 |
| `Cannot find module …/dist/…`, or `TS2307`/`TS2305` for a `@prismshadow/*` import | step 3 was skipped, or `main` moved: install and build again |
| `ERR_PNPM_OUTDATED_LOCKFILE` | the branch changed a `package.json` without its lockfile; run `pnpm install` and commit the lockfile |
| the clone hangs, or the install repeats `[WARN] GET https://github.com/…` | no route to github.com; ask the user for a proxy or a mirror instead of changing the pins |

## Next

[`penguin-harness-dev`](../penguin-harness-dev/SKILL.md) before the first edit: the repository's
shape, what to run for what you changed, and how a change ships.

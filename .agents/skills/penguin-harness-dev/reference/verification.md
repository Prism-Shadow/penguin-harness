# Verification detail

Loaded on demand from `SKILL.md`, which carries the decision itself — the table of what to run
for what you changed. This file is what that decision leans on when something goes sideways:
the known flakes, the two ways a test proves nothing, the CI-polling traps, and how to run a
suite on another machine when the user asks for that.

## Known platform failures that are not your diff

macOS and Windows run only where a CI run asks for every platform — the nightly workflow, the
release's validation, the `ci:full` label, or `gh workflow run ci.yml --ref <branch> -f
platforms=all` — never on a pull request's or a push's own CI, so a platform failure usually
surfaces in a nightly run, a day after the change that caused it — and is filed as the open
`nightly-failure` issue for that workflow, with each failing job's OS and first error lines (a job
that never got a hosted runner is listed as capacity, not as a failure). The Windows job,
`test-windows`, runs the unit suites (no `format:check`, typecheck or e2e); `installer-windows`
runs `scripts/test-installer.ps1` on its own. Two failures there are known: a bare `Failed` worker crash, and an `environment.test.ts` truncation-timing assertion —
rerun before debugging. An `EBUSY` on removing a directory that is some child process's cwd is
real, not a flake.

The local server suite drops a few tests under full parallel load — they time out and pass on
their own. Rerun the file alone before blaming the diff.

## Two ways a test proves nothing

**A fake that is kinder than the real thing hides the bug it was written for.** Transports are
faked at a seam here — `createSocket`, `createClient`, a stubbed `globalThis.fetch` — and the
half that drifts is the failure contract, not the happy path. A fake that hands back a fresh
cursor where the adapter returns the one it was given, or that resolves where production parks,
passes a test whose subject is exactly that path. Write the fake's failure branches from the
adapter's, not from what the assertions need.

**A structural assertion that was already true at the base commit is not a test.** Reading source
text in a test is house style here (20 web test files do it), which makes it easy to assert a
shape the file already had. Replay each new assertion against `git show <base>:<path>` and keep
the ones that fail there.

## A prompt-cache number that moved

The diagnostic reports the **earliest** divergence between two consecutive requests and nothing
after it, because nothing after it matters: the prefix is matched from the front, so the first tier
that differs is where the cache stops and the whole remainder is re-read. `model_changed` costs
everything and has no escape — no breakpoint can sit in front of the model id. `tools_changed`
costs the system prompt and the messages. `system_changed` costs the messages. `messages_changed`
is the ordinary case and is usually fine, since an extended history is exactly what a cache serves.

So read the tier before you read the token count. A change that moved `messages_changed` later in
the conversation is noise; a change that turned `messages_changed` into `system_changed` moved the
cost of every future request in every conversation, however small the diff looked.

Some misses are there by design and the lifecycle suite names each one with its reason: a
thinking-level move, a compaction reopen and a subagent child's first request each read nothing,
even though the tools and system prompt go out byte-identical, because the harness sends one
automatic breakpoint at the end of the request and no entry ever ended at the system block. Those
are properties of what MMSP sends, not defects in the change under test. Adding a **new** name
to that list is the thing you must not do quietly.

The simulator is offline: it encodes the documented rules over the same recordings, which makes it
exact about the harness's half and only as good as the documentation about the provider's. It is
evidence that request assembly did not move; it is not evidence that a live deployment behaves this
way. When the two disagree, the endpoint wins and the simulator's rule is the bug.

## Is the runtime faster, and does the model still read the same

`packages/core/bench/` measures the harness with a scripted provider in place of the model: no
network, no key. It imports a checkout's built `dist` by path, so it measures any worktree, and it
is meant to be given two:

```sh
node packages/core/bench/run.mjs --tree main=<checkout> --tree branch=<checkout> --scene 'tool-calls|stop'
node packages/core/bench/same-requests.mjs <checkout of main> <checkout of the branch>
```

The header of `scenes.mjs` lists what is measured. The two trees run in turn, round by round; `=`
in the table means no difference was shown, and it takes eight rounds to show one. Trust CPU time
before wall time on a busy machine. When a number surprises, profile one run (`node --cpu-prof`)
before believing it: the first two surprises this benchmark produced were its own faults.

`same-requests.mjs` runs one scripted Task through every built-in tool on both checkouts and
compares the request bodies byte for byte. A change to the runtime that is not meant to change what
the model reads must leave it at `the same`; there is no recorded copy to update, `main` is the
reference. What a run may not leave behind (listeners, processes, connections) is counted by
`test/runtime-footprint.test.ts`, the part of this that CI runs.

## Reading CI without fooling yourself

**On a conflicting PR, waiting for CI is waiting for nothing.** The workflows run against the
merge commit GitHub builds from the branch and `main`, and it does not build one while the two
conflict — the checks never start, so polling `statusCheckRollup` returns the same pending or
empty list forever. Read the state before the checks: `gh pr view <n> --json
mergeable,mergeStateStatus` answers `CONFLICTING` / `DIRTY`. Merge `origin/main` into the branch,
resolve, push, and only then expect checks.

**A queued run registers no checks at all**, so "every check is non-pending" is trivially true in
the seconds after a PR opens, and a rollup holding two unrelated fast checks reads as a green
matrix. Poll the run, not the checks — `gh run list --branch <branch> --workflow CI --limit 1
--json status,conclusion,databaseId` — and treat `queued` / `in_progress` as not done. Sanity-check
the check count against a sibling PR before calling anything green.

Two more things that pass silently and are worth checking in the same pass: an auto-merged file is
not a correct file, so read the merged result where two PRs touched one region; and a test constant
pinned to a count the other PR changed fails for a reason that has nothing to do with either change
— derive the count instead of re-pinning it.

**A piped command reports the pipe's exit code.** `pnpm … | tail` succeeds when the build fails.
Check a real artifact, or set `pipefail`, before believing a piped run.

## Running the suite somewhere other than this machine

**Default: run tests here.** Move them to another machine only when the user asks for that in so
many words. A remote run is not a silent optimisation — it changes which environment the result
describes, and a green run elsewhere is not evidence about here unless that was the point.

When asked, `.agents/scripts/remote-test.sh` does the round trip:

```sh
.agents/scripts/remote-test.sh <worktree> [--build "<pkg> <pkg>"] -- <pnpm args>
```

It reads the destination from `PENGUIN_TEST_HOST` — an ssh alias or `user@host`, whatever the
caller's ssh config already resolves — and hard-codes none: the address belongs to the person
running it, not to this repo. It rsyncs sources (`node_modules`, `dist` and `.git` stay behind),
installs with the frozen lockfile, optionally builds, then runs pnpm there.

Four things that each cost a round trip if you assume them away:

- **A non-login ssh shell loads neither a version manager nor corepack.** `ssh <host> node -v` can
  report a Node below this repo's `>=24` engine while the intended one sits under a version
  manager. Source the environment inside the remote command rather than trusting PATH.
- **Resolve the remote home; never spell it.** rsync does not expand `$HOME` in a remote
  destination, and a `~` inside double quotes is not expanded by the remote shell either — both
  silently create a directory named after the variable.
- **Build what the suite reads a `dist` of**, not just core. `SKILL.md`'s table says which; a
  suite importing another package's subpath exports fails to resolve them otherwise.
- **The synced tree may need `git init`.** One core test resolves the checkout root beside
  `pnpm-workspace.yaml`, and a worktree's `.git` is a pointer file, so syncing it verbatim leaves
  a dangling gitdir.

**A difference between the two machines is a finding, not noise.** A suite that passes here and
fails there has usually caught a real environment assumption — a locale-dependent sort, a
filesystem or Node-version difference. Report it and fix the assumption. Pinning the remote
environment to make it green is the same mistake as a fake kinder than the real thing.

# Git CLI for Agent State

Private workspace-internal engine plugin that records an Agent's workbench versions using the
host's `git` command line via pure plumbing commands. Its commits are byte-identical to
`@penguinharness/agent-state-gix`, so it serves as the reference oracle in repository tests and
as an optional local development engine.

## What it does

The plugin contributes an engine to `AgentStateHistoryModule.engines` that probes `git` on
`PATH` once per process and uses standard plumbing commands (`read-tree`, `write-tree`,
`commit-tree`, `update-ref`, `ls-tree`, `checkout-index`, `log`) with an isolated temporary
index file. Nothing is downloaded and `GIT_EXEC_PATH` is left untouched.

## Build and test

This package is marked `private: true` and is not published to npm or bundled into release
artifacts. Build and test inside this repository:

```sh
pnpm --filter @penguinharness/agent-state-gitcl build
pnpm --filter @penguinharness/agent-state-gitcl test
```

The live suites run where `git` is installed on `PATH` and are gated by `PENGUIN_MUST_RUN`.

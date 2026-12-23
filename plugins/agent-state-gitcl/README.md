# Git CLI for Agent State

Engine plugin that records an Agent's workbench versions using the host's `git` command line via
pure plumbing commands. It is optional: `@penguinharness/agent-state-gix` is the default engine,
and an administrator picks this one under **Agent State Engine** in Settings → General. Its
commits are byte-identical to that engine's, so repository tests also use it as the reference.

## What it does

The plugin contributes an engine to `AgentStateHistoryModule.engines` that probes `git` on
`PATH` once per process and uses standard plumbing commands (`read-tree`, `write-tree`,
`commit-tree`, `update-ref`, `ls-tree`, `checkout-index`, `log`) with an isolated temporary
index file. Nothing is downloaded and `GIT_EXEC_PATH` is left untouched.

## Build and test

The package ships with every PenguinHarness install and is published to npm with each release.
Build and test inside this repository:

```sh
pnpm --filter @penguinharness/agent-state-gitcl build
pnpm --filter @penguinharness/agent-state-gitcl test
```

The live suites run where `git` is installed on `PATH` and are gated by `PENGUIN_MUST_RUN`.

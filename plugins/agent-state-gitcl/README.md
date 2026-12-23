# Git CLI for Agent State

Engine plugin that records an Agent's workbench versions using the host's `git` command line via
pure plumbing commands. Its commits are byte-identical to those of
`@penguinharness/agent-state-gix`, so it serves as the reference oracle in repository tests, and
it records versions by itself where that engine is not ready: in a build that carries no native
file for its platform.

## What it does

The plugin contributes an engine to `AgentStateHistoryModule.engines` that probes `git` on
`PATH` once per process and uses standard plumbing commands (`read-tree`, `write-tree`,
`commit-tree`, `update-ref`, `ls-tree`, `checkout-index`, `log`) with an isolated temporary
index file. Nothing is downloaded and `GIT_EXEC_PATH` is left untouched.

On a Mac without Apple's command line tools, `/usr/bin/git` is a stand-in that opens their
installer when it runs. The probe asks `xcode-select` first and gives up instead, with the reason
in the server's log.

## Build and test

Build and test inside this repository:

```sh
pnpm --filter @penguinharness/agent-state-gitcl build
pnpm --filter @penguinharness/agent-state-gitcl test
```

The live suites run where `git` is installed on `PATH` and are gated by `PENGUIN_MUST_RUN`.

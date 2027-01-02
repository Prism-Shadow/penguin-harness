# An evaluation no longer copies files by a command the model wrote

- **Date:** 2027-01-02
- **Type:** fix
- **Scope:** `server`, `cli`, `desktop`
- **PR:** [#2657](https://github.com/Prism-Shadow/penguin-harness/pull/2657)

[中文版](2027-01-02-rsi-workbench-0.2.3.zh.md)

The built-in Self-Evolution Workbench is now [`rsi-workbench` 0.2.3](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/releases/tag/v0.2.3). To evaluate an Agent, the Agent that scores used to copy each case into a new Workspace with a shell command of its own. One stray blank in such a command (`cp -r <case>/statement / <workspace>/`) copied the whole disk, keys among it, to where the tested Agent works, until the disk was full. The workbench now makes that Workspace itself.

## Details

- An Agent that already has the workbench keeps its copy, with the old step, until you update it in the Agent's plugin list. Updating leaves its Benchmarks and scores as they are. Update a paper's RSI toolkit together with it.
- If an evaluation ever filled your disk, look for very large folders in `agents/<agent>/workspaces/` of the Project and delete them.
- This also brings 0.2.2: a score recorded while a Benchmark's page or the list is open appears there within five seconds.

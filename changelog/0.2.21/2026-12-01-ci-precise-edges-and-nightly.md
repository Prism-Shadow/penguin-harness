# CI checks the precise readers of a change, and a nightly run keeps the full cross-OS floor

- **Date:** 2026-12-01
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2010](https://github.com/Prism-Shadow/penguin-harness/pull/2010)

[中文版](2026-12-01-ci-precise-edges-and-nightly.zh.md)

CI's planner replaces its blanket assumptions about the plugins and the library packages with the precise readers of each changed file, pull requests keep macOS and Windows for OS-sensitive input alone, and a new nightly workflow runs the complete cross-platform pass plus the whole browser e2e suite once a day.

## Planning

- A plugin's source or build change runs the plugin's suite and the server's, whose registry and library suites read every plugin's sources and manifest; a plugin that ships a web half checks the Web App's suite from that half alone; the goal hooks' scripts run under core; agent-state-git runs beside the desktop's suite, and its packed check runs in the runtime job; a plugin's catalog metadata (manifest, readme, icon, Skill files, Workbench package) checks the landing hub and the server registry without the browser smoke. A catalog README still selects nothing. Before, any plugin file selected the same broad set of readers.
- Library packages split by half: a change to a package's web half runs the web side (the Web App's suite and its consumers), a change to its server half runs the server side without the web suite or the browser smoke, and a root barrel, manifest or module both halves read checks both sides. The server half reaches behind every non-web subpath export too, where backend packages re-export one. The library suites run in a Linux shard of their own, split in two halves when more than four packages are selected.
- The installer jobs run for direct CLI changes and CLI relocks, the lockfile, the packaging scripts that stage what it bundles, the download page's rules, and the install scripts — no longer for the npm packaging path at large, nor for packages that merely resolve the CLI transitively.
- The live provider e2e (real model API calls) runs as its own job when the core sources speaking to the providers changed, instead of riding the installer job; a packaging change runs neither.
- A pull request keeps macOS and Windows only when OS-sensitive input changed: an OS-coupled package's own sources (core, cli, desktop, hmr, the terminal and sandbox libraries, the sandbox plugins, agent-state-git), an OS-named or OS-branched file, a lockfile change, or the installer or runtime paths. The `ci:full` label forces a full run; pushes to main run cross-OS checks for affected packages, while releases and the nightly workflow run the complete cross-OS suite, and the plan's step summary says which way a run went.

## Nightly

- A new workflow (`nightly.yml`) runs daily at 19:00 UTC: the complete CI pass (`full: true`) at the default branch's latest commit, plus the whole mock-LLM browser e2e suite in four shards, building the server and the Web App while the browsers download as browser-smoke does. A summary job reports both halves in the run summary and fails the run when either failed; a manual dispatch can pick a ref and skip the e2e half.

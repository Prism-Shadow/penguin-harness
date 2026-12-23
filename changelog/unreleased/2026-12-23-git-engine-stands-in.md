# Workbench versions are recorded also where the built-in Git engine has no file

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `plugins/agent-state-gitcl`, `docs`

[中文版](2026-12-23-git-engine-stands-in.zh.md)

A build without the native file of `agent-state-gix` for its platform had nothing that could record a workbench's versions, and its workbenches could not be saved or restored. `agent-state-gitcl`, which uses the computer's own `git`, is now listed beside it and takes over there by itself. Where gitoxide is ready it is used as before.

On a Mac without Apple's command line tools, looking for `git` no longer opens their installer.

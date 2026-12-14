# Plugin installs write only the files that change

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `core`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2210](https://github.com/Prism-Shadow/penguin-harness/issues/2210)

[中文版](2026-12-14-incremental-plugin-installs.zh.md)

Installing a plugin on an Agent that already has it now compares what is on disk with what the install would write, byte for byte:

- **Skills and hook packages:** a folder that already holds exactly the files the install would write is left as it is. Any difference — an edited file, a file the plugin does not ship, an empty folder inside — still replaces the whole folder, as before.
- **Workbenches:** only the source files whose bytes differ are written; the others keep their place. When nothing differs and the install receipt is already current, no file is written. `.harness/` is still cleared on every install, so the next load records the running harness.

The end state on disk is the same as before; an update that changes a few files of a large workbench (its UI bundle of over 1 MB among them) now writes those files alone.

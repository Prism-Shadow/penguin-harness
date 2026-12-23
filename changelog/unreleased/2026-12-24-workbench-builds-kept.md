# Apps open without being compiled again after each start

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `library/workbench`, `library/http`

[中文版](2026-12-24-workbench-builds-kept.zh.md)

The first time you opened an Agent after starting PenguinHarness, the server compiled all of that Agent's apps again, and nothing else got an answer meanwhile. It now loads what it compiled last time, as long as neither the app nor PenguinHarness has changed.

## Details

- The compiled files stay in the app's folder. What they were made from is written down in `workbench-builds/` in the Agent's directory: the source, the compiler, this version of PenguinHarness, the interfaces and the page components the app was checked against, and a hash of each compiled file. If any of these differs, or a compiled file was changed or is damaged, the app is compiled and checked as before.
- A sandboxed Agent can't write to `workbench-builds/`, so it can't pass off changed files as checked, unless its Workspace contains PenguinHarness's data folder.
- An app that failed to load, and one that uses packages installed in its own folder, are compiled at every start as before. So is every app you reload by hand.
- The compiler reads the files exactly as they were when the app's version was determined, so an edit made during a compile never ends up in the older version.
- An app's history no longer says that a file was deleted when the file just couldn't be read. Such a file is read again for a moment; if it still can't be read, no version is recorded.

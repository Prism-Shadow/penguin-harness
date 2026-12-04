# CI builds the server before typechecking a plugin built against the server's sources

- **Date:** 2026-12-03
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2042](https://github.com/Prism-Shadow/penguin-harness/pull/2042)

[中文版](2026-12-03-ci-plan-server-source-readers.zh.md)

Some plugins compile against the server's sources: their tsconfig extends the server's, as browser-automation's does. When one of them is in a pull request's typecheck, the planner now also builds the server (`@prismshadow/penguin-server...` in `typecheck_build`). The server's build generates `src/ifaces.json`, which those programs read, and no `package.json` edge pulled the server in. Before, a change that typechecked only the server and such a plugin built neither the server nor anything that depends on it, and the plugin's `tsc` failed with TS2307 on `ifaces.json`.

The dock store's test no longer times out on Windows. The bottom dock's height rule took one constant from the launcher's state module, which imports the Web App's internal barrel, so every `import()` of the dock store loaded the whole app; the first one, in a `beforeAll` hook, overran the 10 s hook timeout on the Windows runner. The launcher's fixed geometry now lives in `library/session/src/web/dock/launcher-geometry.ts`, a module with no imports, and the launcher's state module re-exports it.

The server's plugin-registry test gives its catalogue `beforeAll` 120 s. That hook runs the interface generator once per built-in plugin and overran the 10 s default on the macOS runner.

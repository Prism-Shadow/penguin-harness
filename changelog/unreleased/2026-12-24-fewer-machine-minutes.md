# Kit Checks takes fewer machines

- **Date:** 2026-12-24
- **Type:** process
- **Scope:** `scripts`, `web`

[中文版](2026-12-24-fewer-machine-minutes.zh.md)

The browser tests of the gallery and the pictures of its pages were two jobs that built the same gallery. They are now one, "Gallery and pictures", and a failure in one half still lets the other run.

On a topic branch this job runs for the commit named final, as "What the owner sees" does: with `Final: yes` in that commit's message, or when the workflow is started by hand on the branch. Every other run says in its summary that both did not run. Types, the web tests, the kit and its docs are checked on every push as before, and `ui-rewrite` and `kit/next` always run everything.

## Details

- Of the two jobs "What the owner sees", only one with a spec that starts WebKit installs it.

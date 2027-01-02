# First start on a small server: the CLI waits for the server, and the first boot no longer peaks near 2 GB

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `cli`, `server`, `trace`
- **PR:** [#2163](https://github.com/Prism-Shadow/penguin-harness/pull/2163)

[中文版](2026-12-11-first-start-small-server.zh.md)

- **The CLI waits for a server that is still starting.** A server writes its lock as soon as it has its port and answers every request with a "starting" 503 until it is up. A command that attached to it, or had just auto-started it, used to pass that 503 on: on a fresh install, `penguin chat` opened with "the Project's default model" in place of the model and the first message failed with `Server error 503 (http_error)`. Each request now waits that answer out, for up to two minutes, with one line on stderr, and is then sent as usual.
- **The harness history keeps its copy of a booted version without holding it in memory.** Every boot of a new version, a fresh install's first included, keeps the version's upgrade body under `<root>/harness-history/versions/` for rollback. The body was built whole in memory and gzipped synchronously: on a packaged release that peaked at about 1.3 GB in the server process and blocked its event loop for seconds, during the start the person was waiting on. It is now streamed to the file a piece at a time through an asynchronous gzip, and the boot writes the history line at once but keeps the copy a minute later. The file holds the same body as before.
- Measured on a 1-CPU, 2 GB, no-swap scope, the 0.2.22 release against the same release with this change applied: the first boot's peak memory dropped from about 2.0 GB to 1.2 GB for the whole scope (the server process from 1.8 GB to 0.8 GB at boot), and the server answered after 9.3 s instead of 15.6 s.

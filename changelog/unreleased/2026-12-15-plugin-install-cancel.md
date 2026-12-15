# Plugins: an install can be cancelled midway, and a cancel puts everything back

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `web`, `ui`, `server`, `cli`, `library/plugin`, `library/setting`
- **PR:** [#2257](https://github.com/Prism-Shadow/penguin-harness/pull/2257)

[中文版](2026-12-15-plugin-install-cancel.zh.md)

A plugin install now has a **Cancel** button while it runs. In the install dialog it sits before **Continue in background**. The update dialog has one too, and the batch download dock has **Cancel all** plus a cancel icon on each queued or running row (**Cancel this one**).

A cancel stops the step under way at once: a download is aborted, and an npm install is killed together with every process it started, on Windows as well. Then everything the install had done is undone, newest first. The plugin is removed from each Agent it was added to, keeping its apps' data folders. A blank Agent the install created is deleted. A package the install put in the server's plugin library is taken out again. On the server, the plugin library's folder is restored to what it was before the install: no half-unpacked package, no partial `node_modules`. Cancelling an update keeps the old version. The dialog then reads **Cancelled installing X**, the step it stopped at is marked, and the log lists each thing undone before a final **Cancelled**. **Back** and **Done** close it, and installing again works as usual.

Once the server starts re-assembling for the plugin's module, enables a shipped module, or hands the plugin to another machine, the install can no longer stop. From there the button becomes the plain words **Finishing…**, and the install runs to its end.

On the server:

- An install request may carry a `run` id (`POST …/plugins/installed`, and the archive import). The stream answers with a `run` event `{ id, cancellable }`, sent again with `cancellable: false` at the commit point.
- `DELETE /api/projects/:projectId/plugins/installed/runs/:run` cancels it. It answers 202 `{ state: "cancelling" }`, 409 `install_committing` past the commit point, or 404 `install_not_found`. The cancelled install itself ends with 409 `install_cancelled`.
- Closing the page or dropping the stream does not cancel an install.
- Before an install changes the plugin library's folder, the server takes a snapshot of it. A failed install is rolled back to that snapshot as well, not only a cancelled one.
- A server that stops in the middle of an install rolls the folder back when it next starts, and logs each install it rolled back.

In the CLI, `penguin plugin install` cancels on the first Ctrl-C and rolls the install back the same way. A second Ctrl-C exits without waiting. The command then exits with status 130.

See [backward compatibility](2026-12-15-backward-compatibility.md) for how this works with an older server.

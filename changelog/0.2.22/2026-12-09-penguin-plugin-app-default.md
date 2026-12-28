# An app is a plugin package with a workbench, built and installed from the CLI

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `cli`, `server`, `desktop`, `skills`, `web`
- **PR:** [#1973](https://github.com/Prism-Shadow/penguin-harness/pull/1973)

[中文版](2026-12-09-penguin-plugin-app-default.zh.md)

When you ask an agent for an app, tool or page inside PenguinHarness, the `penguin-plugin` Skill
now builds it as a plugin package with a workbench, adds it to the agent and leaves its tile in
the App Center. Before, it wrote a bare workbench into one agent's State. The CLI now covers every
step, so the agent does them itself, the desktop app included.

## Details

- `penguin plugin build [directory]` writes a package's `ifaces.json` with PenguinHarness's own
  generator (`penguin-kit build`), so the package needs no `node_modules`, no npm and no network.
  It then reads the package as the plugin library will and lists what it carries. The desktop app
  ships the generator beside its CLI. A CLI pushed to a machine as one file has none and says so.
- `penguin plugin link` accepts any kind of plugin, including a package of workbenches, Skills,
  hooks or MCP servers alone. It used to refuse every package without server modules, with an
  error saying the package contributed none of these. Such a link is listed once, as a link in
  the plugin library, with no fault for the entry file it does not need. After a link or an
  install of such a package, the CLI names `penguin agent plugin add` as the next step.
- `penguin plugin install <directory> --overwrite` also replaces the same version of a package
  without server modules, so an edited package can be uploaded again on a server without npm.
- The `penguin-plugin` check helper gains `--sync <package_dir> <agent_id>`, the single step to run
  after every edit. It builds the package, links or uploads it, adds it to the agent again (which
  rewrites the agent's copy, so an edit of a linked package arrives without a new version) and
  checks each workbench: `error: null`, its tab, no hints, and its App Center tile.
- The Skill's default can still be overridden: ask for just a workbench on one agent, or for no
  App Center tile. Undo treats the package as the source: **History → Restore** restores only the
  installed copy, so the Skill copies the restored files back into the package before the next
  sync. Removing the app is `penguin agent plugin rm`, which keeps the workbench's data folder
  unless the user asks for `--delete-data`.
- **Build New App** on the new chat page and **Create an app with AI** in the App Center ask for the
  new default.

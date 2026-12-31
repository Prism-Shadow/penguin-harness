# Test a plugin

## Unit testing using vitest

Unit tests live under `test/*.test.ts` in the plugin package and run with `vitest run` (`"test": "vitest run"` in `package.json`), without starting a server or a desktop shell.

- **Declarations and shipped files.** Rebuild `ifaces.json` first (`penguin plugin build`, or the package's own `build`), then check what the package declares: pass each skill directory under `skills/` to `validateSkillDir(dir)` from `@prismshadow/skills` (it validates `SKILL.md` frontmatter and body and returns `[]` on success), and pass the package directory to `readLibraryPackage(dir)` from `@prismshadow/penguin-core` to run the same checks the plugin library runs on load (version, `ifaces.json`, card fields, icon bytes, hook manifest and MCP declarations).
- **Module logic.** Import your module functions directly and test command arguments, profile builders, parsers and failure paths with injected probes or mocked child processes so the suite runs deterministically on any host.

## E2E testing using electron

End-to-end tests drive a real PenguinHarness desktop shell over Playwright's Electron channel (`_electron.launch`, wrapped by `@penguinharness/penguin-testing-electron`) so UI contributions and registered capabilities are verified in an actual window instead of a mock:

1. **Prepare an isolated instance.** Point `PENGUIN_HOME` and `PENGUIN_BROWSER_DATA_DIR` at a persistent path under the repository root — `<repo>/.data/penguin-testing-electron/penguin` and `<repo>/.data/penguin-testing-electron/chrome` (add `.data/` to `.gitignore`) — and seed project config and credentials from the current harness so the shell boots without interactive prompts and nothing of the user's own data root is touched.
2. **Launch the shell and take the window.** Start Electron on the desktop entry with `_electron.launch` (or `launchHarness()` from the testing driver) and await `app.firstWindow()`, which returns a standard Playwright `Page`.
3. **Install, assert, and clean up.** Link or install the plugin under test into the running instance, assert the rendered UI and behavior with Playwright locators and `expect` (or run the plugin's `@Component()` `TestUnit` declarations in the shell), then remove the plugin and close `app` in `finally` so the instance returns to a clean state. On Linux, run headless under Xvfb and skip cleanly (`describe.skipIf`) when no display is available.

## Integration testing using a separate penguin instance

An app's workbench is tested against the host it runs in (the check helper above). A plugin package you are building for others is tested the same way every deployment will see it: loaded by a real server through the plugin prefix. Run that against a **separate instance**, never against the user's own data root:

1. Start an isolated instance with its own data root, on a free port. Pick a path to keep using, not the user's data root and not a temporary directory — a `.data/` directory inside the repository you are building the plugin in, for example `.data/penguin-plugin` (add it to `.gitignore`). The install cache, the linked plugins and the instance's own state are worth keeping across rounds of testing, and a directory the system may clean loses them:
   ```bash
   PENGUIN_HOME=<repo>/.data/penguin-plugin penguin server --port 7365
   ```
   `PENGUIN_HOME` moves the whole data root (`~/.penguin/data` by default) — a fresh one has no Project, no agents and no server yet, so nothing of the user's is touched. The first boot prints the first-login link; `penguin auth login --server http://127.0.0.1:7365 --user-id admin` signs in and sets a password. Between test rounds, stop the server with `penguin server stop --root <repo>/.data/penguin-plugin` (or Ctrl+C the supervisor) and start it again on the same `PENGUIN_HOME`: the linked plugins and everything the instance recorded are still there.
2. Build the package and link it into that instance's plugin prefix — no publishing, no copying; the directory stays where you are editing it:
   ```bash
   penguin plugin build /path/to/your-plugin
   PENGUIN_HOME=<repo>/.data/penguin-plugin penguin plugin link /path/to/your-plugin
   ```
   Any kind of plugin links: server modules, or Skills, hooks, MCP servers and workbenches alone. The command reads the directory as a plugin package first (a `package.json`, a built `ifaces.json`, contributions that pass the library's checks — the same read an install goes through) and refuses in place with the reason if it is not one. A link is a symlink into `<PENGUIN_HOME>/plugins/node_modules/`; the loader follows it to the real directory, so the loaded plugin is the files you are editing. It does not run the package's install scripts; dependencies you need are yours to install in the package directory.
3. List the plugin where a Project can load it: on the Web App's **Plugins** page of that instance (install it on an agent from the library, or add it to the Project when the package carries server modules), or through `penguin plugin list --server http://127.0.0.1:7365`. A Project change re-assembles the App without a restart; the **Plugins** page row shows the version read from your directory, and a link row is marked as linked.
4. Exercise the capability for real, then edit and reload: the Skills, hooks and workbenches a package contributes install on an agent (`penguin agent plugin add <name> --agent-id <id>`) — start a chat and check the behavior; the server modules it lists load with the next App — check the row's status and the server log. After an edit, rebuild `ifaces.json` if the declaration changed (`penguin plugin build`), then add it to the agent again or re-list it so the copy is refreshed; the page reads the new version straight from the directory. `penguin plugin remove <name>` removes the link and its record and leaves your directory untouched.

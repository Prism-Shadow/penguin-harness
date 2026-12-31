# Plugins

Gets a plugin package onto the server, checks it, loads its server modules, and copies its Skills, hooks, MCP servers and workbenches onto Agents; the Plugins page is its face. How a workbench runs once it is there belongs to the app-center component. Writing a plugin is the `penguin-plugin` Skill.

## Where it lives

| Path | What |
| --- | --- |
| `library/plugin/src/loader.ts` | Which plugins this process loads, and where a name resolves |
| `library/plugin/src/install*.ts`, `direct-install.ts`, `vet.ts` | Install as a transaction, with and without npm, and the check of what arrived |
| `library/plugin/src/plugin-library.ts`, `packages/core/src/plugin/library*.ts` | Reading what a package carries, and copying it onto an Agent |
| `library/plugin/src/plugin-modules-service.ts`, `module-rule.ts` | An Agent install that brings a server module: list, load, or ask the administrator |
| `library/plugin/src/registry*.ts`, `market.ts` | The published index and the market's selection |
| `library/plugin/src/routes/`, `web/`, `cli/` | Routes, the Plugins page, the command's texts |
| `packages/cli/src/commands/plugin.ts`, `library/agent/src/cli/agent-plugin.ts` | `penguin plugin`, `penguin agent plugin` |
| `library/toolchain/` | `penguin-kit`: writes `ifaces.json` from `src/index.ts` |
| `plugins/<name>/` | The plugins developed here; others are pinned by the hosts' `package.json` |
| `<root>/plugins/` | An npm prefix: what an administrator installed |
| `<root>/projects/<project>/.project_config.toml` | `[plugins]`, `[plugins.<machineId>]`: which server modules a Project asks for |

## Rules

- Two halves, two lists. Library content (Skills, hooks, MCP servers, workbenches) is copied per Agent and writes no table. Server modules are listed per Project and loaded per process. Never answer for one from the other.
- One module tree per process: it runs the union over all Projects, so what a plugin contributes is visible to every Project. A plugin that must be narrower checks the calling Project itself.
- Loading reads files only, before the platform and the database exist. One bad entry is reported and skipped; it never fails the boot.
- `<root>/plugins` resolves before the shipped plugins, so a package of the same name shadows a built-in. An install that would do that is refused; only `penguin plugin link --force` may.
- Read what a package carries from its `ifaces.json`, never by running its code.
- An install is a transaction under the prefix lock: anything that fails or is cancelled before the commit point puts the prefix back byte for byte, and an interrupted one is recovered at the next start. Do new disk work inside it.
- Verify a download against the sha512 the index or registry pins, before unpacking. A mismatch refuses, on every channel.
- The desktop app may have no npm. `direct-install.ts` must leave the same end state, or refuse with the reason.
- Installing several plugins on an Agent resolves all names before the first write: all of them or none.
- A package from a link or a file is listed in this machine's own table only. By name, another machine would fetch something else from the registry.
- Changing a table re-assembles the App in place (`ReassemblyChange`): running Tasks and terminals are handed over, and a tree that fails to boot puts the old table back. Nothing after the re-assembly may rely on the old App's objects.
- Built-in modules load on an Agent install by any member; any other needs the administrator. Deciding a request, and uninstalling from every Agent, take a person's sign-in (`requireHuman`), not the API token Agents hold.
- Listings are allowlists: Skill bodies and hook scripts never travel in them. The browser never fetches a market picture from another host; the server does.
- Uninstalling keeps a workbench's data and says where, unless `deleteData` is asked for.

## Change together

- A new kind of thing a plugin can carry: a slot of `PluginLibraryModule` (`library-module.ts`), core's reader, install and uninstall on an Agent, the plugin detail, `penguin plugin build`'s summary, the `penguin-plugin` Skill, the docs page `skills`.
- A Skill's text: its own `version`. Keep its `## Before you start` section: `plugin-library.test.ts` wants one in every shipped Skill. Hook scripts or commands: the contribution's `version`. The card: neither.
- A plugin's `src/index.ts`: run its `build`, or the library keeps reading the old `ifaces.json`.
- **A new built-in plugin, or one taken away or renamed: the [Harness Map](https://penguin.ooo/map/) in the same pull request.** "The Harness Map" below says where.
- An external built-in's version: the pins in `packages/server`, `packages/cli` and `packages/desktop`, then the lockfile (`plugins/README.md`).

## The Harness Map

The site's map (`packages/docs/map/content/`) shows every built-in plugin with the modules, code, commands and Skills that belong to it. A new one has to be placed by hand; CI's style job fails until it is.

1. `extensions.ts`: a `plugin(...)` entry with its title and one sentence, and its few words in `NOTES`. A plugin pinned from another repository gets one too.
2. The module it is for, so that pointing at the plugin lights something: name its folder in that capability's `owns` (`footprints.ts`) or `wires` (`capabilities.ts`). Only what a person sees as a feature of its own becomes a new module, in `capabilities.ts`, with a principle and its three documents.
3. What it brings: a Skill in `skills.ts`, a file of the data folder in `data-folder.ts`, an outside download with its mirror in `downloads.ts`. After a new or changed command: `pnpm --filter @prismshadow/penguin-cli test help-size -u`.
4. Do not write where it takes effect (default Agent, system Agent, on demand): the build reads that from the plugin's card. Look on the page that it stands in the group you meant.
5. `pnpm --filter @prismshadow/penguin-docs exec vitest run map` names what is still missing. A count past its limit in `../budgets.json`: fold it into something that exists, or raise the limit with the reason.

## Prove it

```sh
pnpm --filter @prismshadow/penguin-library-plugin exec vitest run
pnpm --filter @prismshadow/penguin-server exec vitest run test/plugin-library.test.ts test/plugins-installed.test.ts test/plugin-modules.test.ts
pnpm --filter @prismshadow/penguin-web exec vitest run library/plugin
node scripts/check-plugin-versions.mjs origin/main
pnpm --filter @prismshadow/penguin-docs exec vitest run map
```

The Web App's suite runs the page's tests, after `pnpm --filter @prismshadow/penguin-web gen:ifaces`.

Install and cancel: server `plugin-install-cancel.test.ts`, `plugin-install-without-npm.test.ts`. The index: `plugin-registry.test.ts`, `plugin-market.test.ts`. A plugin's own tests: `pnpm --filter @penguinharness/<name> test`.

## Read more

`rfcs/PRFC-0003-plugin.md` (loading), `PRFC-0005-plugin-versioning.md` (one copy per package), `PRFC-0006-plugin-distribution.md` (index and integrity), `plugins/README.md`, docs page `skills`.

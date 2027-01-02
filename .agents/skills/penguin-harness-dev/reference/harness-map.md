# Placing something new on the Harness Map

The site's map ([penguin.ooo/map](https://penguin.ooo/map/), `packages/docs/map/content/`) shows every built-in plugin with the modules, code, commands and Skills that belong to it. Whatever is added, renamed or taken away has to be placed by hand, in the same pull request; CI's style job fails until it is. `packages/docs/map/content/README.md` explains each file.

## A new built-in plugin

1. `extensions.ts`: a `plugin(...)` entry with its title and one sentence, and its few words in `NOTES`. A plugin pinned from another repository gets one too.
2. The module it is for, so that pointing at the plugin lights something: name its folder in that capability's `owns` (`footprints.ts`) or `wires` (`capabilities.ts`). Only what a person sees as a feature of its own becomes a new module, in `capabilities.ts`, with a principle and its three documents.
3. What it brings: a Skill in `skills.ts`, a file of the data folder in `data-folder.ts`, an outside download with its mirror in `downloads.ts`. After a new or changed command: `pnpm --filter @prismshadow/penguin-cli test help-size -u`.
4. Do not write where it takes effect (default Agent, system Agent, on demand): the build reads that from the plugin's card. Look on the page that it stands in the group you meant.
5. `pnpm --filter @prismshadow/penguin-docs exec vitest run map` names what is still missing. A count past its limit in `../budgets.json`: fold it into something that exists, or raise the limit with the reason.

## A new library, package, command or Skill

A node with its `source` in the file of its region: `libraries.ts` (libraries), `engine.ts` (packages), `entrances.ts` (commands), `skills.ts`. Then the module it belongs to, as in step 2 above, and step 5.

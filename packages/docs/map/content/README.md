# Harness Map content

One file per region, named after it: `scenarios.ts`, `entrances.ts`, `capabilities.ts`, `libraries.ts`, `engine.ts`, `extensions.ts`, `rules.ts`, `repositories.ts`. Each exports `nodes: MapNodeInput[]` (`../src/types.ts`), the region's own node first, and may export `edges: MapEdge[]`. `journeys.ts` exports `journeys: Journey[]`.

- Never type what code can say: a name, a count, a default value, a version. Use a `FactRef`.
- A library, package, plugin, command, Skill, root folder or file of the data folder is bound by `source` and placed once. Whatever has no node here is still on the map under its default place, and the map's test names it.
- An `id` is a public URL. Do not change one that has shipped.
- `capabilities.ts` is read by people who do not program. `title`, `line` and `more` say what one sees, gets and wants it for, and call the one who works "the AI" (in `more` also Agent); how it is built goes into `code`. A capability's `line` is a phrase, not a sentence, and best a likeness everybody knows (「类似 VS Code 的本地编辑器」). What misleads if unsaid (the computer has to be on, nothing is asked first) is `caution`, one calm sentence; `begin` is the two or three steps to start, with the names of the buttons. Check each sentence against the product.
- A tree has little room behind a name: 24 columns, 36 for commands and files, a Chinese character taking two. Where `line` is longer, write a `note`.
- An entry of a tree is made for the capabilities that name its code. Where code cannot say it, list the entry in the capability's `wires`; mark it `base` when every capability needs it. Name the capability a person would think of first, and leave an entry without one rather than wire it to something it is not made for.
- `data-folder.ts` holds the data folder (part of `engine.ts`), `skills.ts` the Skills and which one to use for what: `use` is the task as a person would name it, going on from 「我想……」 and "I want to …".
- `repositories.ts` also writes `repositoryGuides`, how to start in each core repository, and `setup-prompt.ts` the prompt the page copies. Other repositories are not in the build: after a change run `pnpm --filter @prismshadow/penguin-docs map:check-repositories`, and let an agent follow a changed prompt in an empty folder.

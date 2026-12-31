# A2UI

The blocks a reply can carry (choices, forms, steps, callouts, charts, widgets, Mermaid): their grammar, checker, drawing and text form. It never sends anything: a pick or a filled form becomes text in the message box, and the user sends it (`chat.md`). When a model writes a block is the job of the a2ui Skill.

## Where it lives

| Path | Holds |
| --- | --- |
| `packages/a2ui/src/` | the grammar: catalog and limits, fences, validation, text fallback, fill text and its inverse, checker |
| `packages/ui/src/components/content/a2ui/` | the components, their registry and drafts |
| `library/session/src/web/chat/a2ui-reply.ts`, `a2ui-answered.ts` | fill text into the composer; which questions are answered |
| `packages/web/src/lib/a2ui-drafts.ts` | half-filled answers, kept with the account |
| `packages/cli/src/a2ui-stream.ts`, `library/messaging/` | the text form in a terminal and in chat apps |
| `scripts/build-a2ui-check.mjs` | bundles the checker for the Skill, which ships in the external plugin `@penguinharness/a2ui` |

## Rules

- One grammar for the Web App, the CLI, the messaging channels and the checker. Never parse or validate a block anywhere else.
- Keep `packages/a2ui` pure TypeScript without dependencies. Only `cli.ts` may use Node, and it is not exported.
- Validate before you draw: a renderer never sees a block the catalog refuses.
- Tell an error (the block is not drawn) from a warning (it is). End every message with what to do: a model reads it.
- A block that cannot be drawn shows its source and the first error in one line. It never breaks the reply around it.
- Every type has a text fallback that says the same: a terminal and a chat app show only that.
- The fill text is what the user would have typed. Its inverse finds answered questions in old chats, so an old form must stay readable.
- Send nothing on a click. Give the user the text to edit.
- Find fences by the CommonMark rules: a block shown inside another code fence is an example, not a block.
- Refuse Mermaid directives and never give block text to the page as HTML.
- Parse a block once, when its fence is closed. While the reply streams it is a quiet placeholder.

## Change together

- A type or a field: the catalog, validation, fallback, fill text and inverse, the component and its registry entry, its gallery board, the Skill's `SKILL.md` and `references/components.md`, `chat.*.md` (Rich output blocks).
- Any source of `packages/a2ui`: rebuild the checker (`pnpm build:a2ui-check`) and release the plugin that ships it. `a2ui-skill.test.ts` fails while the installed bundle is older than the sources.
- The language of labels: `lang.ts` follows the reply, not the interface.

## Prove it

- Grammar: `pnpm --filter @prismshadow/a2ui test`; the Skill as shipped: `a2ui-skill.test.ts` there.
- Drawing: `packages/ui/test/a2ui*.test.ts`; looks: the gallery board, in each theme.
- Composer: `library/session/src/web/test/a2ui-reply.test.ts`, `a2ui-answered.test.ts`, web `a2ui-drafts.test.ts`.
- A real block in a real chat: Playwright, `packages/web/e2e/run.sh smoke`.

## Read more

- `packages/a2ui/README.md`, `packages/ui/README.md` (A2UI in a reply), `packages/docs/content/chat.en.md` (Rich output blocks)

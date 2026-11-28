# The web-design Skill holds generated UI to the standard of the best products

- **Date:** 2026-11-28
- **Type:** feature
- **Scope:** `skills`, `docs`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-11-28-skill-web-design.zh.md)

The `software-development` plugin's `web-design` Skill (`2026.11.04.1` → `2026.11.28.1`) was rewritten from a house style that every page applied into a design workflow. An agent now studies strong references for the product's category, commits to an art direction, designs the task flow and every state, and renders and critiques its own result before handing it over. PenguinHarness's own look moved to a reference file and became one direction to choose.

## The workflow

- Six steps: understand the job; pick two or three references and write the lessons that apply; write down an art direction before any code (type, colour, space, shape, motion, imagery, voice, one signature element and a rationale), state it in the reply and keep it at the head of the stylesheet; design the primary flow and every state (empty, loading, error, success, partial, offline, long content, many items, disabled); build from tokens; then capture, name the three weakest things, fix them and capture again, at least twice.
- The bar names what counts as failure: the template look (a centred hero over three feature cards, the four-tile dashboard), unchosen defaults, a page that exists only in its happy state, filler or invented copy, and a page never looked at. A checklist closes every delivery.
- How to look at the result: `penguin browser` screenshots with CDP viewport and colour-scheme emulation, a headless browser (Playwright or an installed Chrome), `read_file` on each capture, and what to say when nothing can render.
- Where the ambition goes depends on the medium: a Workbench page keeps the host's theme and puts it into the task flow, density, states and copy; a standalone app or a landing page gets a full art direction; an existing project keeps its own components and tokens.
- The question from [#1489](https://github.com/Prism-Shadow/penguin-harness/pull/1489), Workbench or standalone app, is unchanged; a Workbench now follows the workflow inside the host's design system.

## Reference files

- `reference/references.md`: exemplars by category (productivity, developer tools, fintech, dashboards, commerce, editorial, consumer, landing pages, chat, settings) and what each teaches, a table by the craft to learn, and design systems worth reading.
- `reference/craft.md`: checkable rules for typography, colour, space, shape, icons and imagery, charts, motion, copy, states, interaction, accessibility and performance, and a catalogue of AI-default tells with what to do instead.
- `reference/penguin-house-style.md`: the former default look (tokens, typography, components, motion, page layout and the paper editorial theme). Its section headers no longer carry an eyebrow, and no label in it is under 12px.
- `reference/chat-interface.md`: the chat and docs-QA recipe (streaming, thinking, citations, the IME-safe composer, attachments, states), with its values mapped to whichever direction is chosen.

## Elsewhere

- The plugin's card, its npm description and the plugins table in the Skills docs describe the new Skill.

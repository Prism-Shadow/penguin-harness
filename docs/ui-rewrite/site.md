# The kit site

The site is the kit's documentation, its demo gallery and the surface the review loop screenshots. It lives in `packages/kit-site` and replaces `packages/ui-gallery` at cutover.

- **Structure and demos copy ui.shadcn.com** (shadcn-ui/ui `apps/v4`, MIT). Its routes, page anatomy, preview/code tabs and navigation are what people and agents already expect from a component site.
- **Agent material copies ui.lobehub.com**: `llms.txt`, `skills.md`, `design-tokens.md`, `styling-overrides.md`, a project `AGENTS.md`, and a distributable skill.
- **The look is ours.** The site itself is built from the kit, so it is the first screen the design language has to hold up on.

The stack is Vite + React 19 + React Router + MDX, like the rest of the repo's sites; shadcn/ui's Next.js and fumadocs are not ported.

## Routes

| Route | Copied from | Holds |
|---|---|---|
| `/` | ui.shadcn.com `/` | Hero, then a wall of live example cards built from the kit (shadcn/ui's `cards`) |
| `/docs` | `/docs` | Get started: Introduction, Installation, Theming, Dark mode, Styles, Typography, i18n, Skills, llms.txt, Changelog |
| `/docs/components` | `/docs/components` | The component index, grouped as in inventory.md |
| `/docs/components/<name>` | `/docs/components/base/<name>` | One page per component (anatomy below) |
| `/docs/ai` | `/docs/components` AI group + AI Elements | Chat and agent components |
| `/blocks` | `/blocks` | Whole-screen blocks: settings, console, chat, session list, auth, landing sections |
| `/charts` | `/charts` | Chart types, each with variants |
| `/themes` | `/create` theme customizer | Live theme and style switcher, token export |
| `/design`, `/design/<page>` | primer.style and Carbon's foundations | The design language for people: one short page per area of `packages/kit/DESIGN.md`, with live do/don't examples, the palette, every token and the terminology; each page's `.md` carries its DESIGN.md sections in full (DESIGN.zh.md in Chinese, kept in step by `scripts/check-design-zh.mjs`). `/colors`, `/tokens` and `/motion` redirect here |
| `/llms.txt`, `/skills.md`, `/docs/**.md` | ui.lobehub.com, ui.shadcn.com | Machine-readable docs: every page is also served as Markdown |

## Chrome

Copied from ui.shadcn.com's `components/`:

- **Header:** logo, main nav (Docs, Components, Blocks, Charts, Themes, Colors), command-menu search (⌘K), GitHub link, language switch (zh / en), mode switch, theme switch.
- **Left sidebar:** the docs and components tree.
- **Right rail:** the page's table of contents, plus "Copy page" (Markdown) and "Open in Claude / ChatGPT" actions.
- **Footer:** short credit line.
- **Mobile:** the sidebar becomes a sheet.

## Component page anatomy

Every `/docs/components/<name>` page has the same sections, in this order, copied from shadcn/ui's base pages:

1. Title, description, and links to the Base UI part it wraps and to its API reference.
2. **Preview** — `<ComponentPreview name="<name>-demo" />`, with Preview and Code tabs.
3. **Installation** — the import line (the kit is a package, so there is no CLI step).
4. **Usage** — the smallest correct snippet.
5. **Examples** — one `ComponentPreview` per example: every variant, every size, states (disabled, loading, invalid), composition with other parts, and a long-content / Chinese-text example.
6. **API Reference** — one table per part, generated from the TSDoc of the component's props.
7. Prev / next links.

## Review surfaces

Each page is reachable in every combination the review loop screenshots, through query parameters so a screenshot script can drive it:

`?theme=<id>&mode=light|dark&lang=zh|en&style=<style>&worst=1`

`worst=1` swaps demo data for the worst case (long names, unbreakable strings, empty sets, huge numbers, Chinese and emoji), as the `break-ui` skill does.

There is also a bare route `/view/<name>-<example>` that renders one example alone on a blank page, for focused screenshots, like shadcn/ui's `(view)` route.

The copyable demos keep tidy data, like ui.shadcn.com's, and speak the site language: the source under View Code is the English file, and the zh page loads the same demo compiled with its copy from `src/examples/zh.json` (`scripts/lib/demo-i18n.mjs`; `check:demo-zh`, part of the site's `test`, fails on demo copy with no Chinese). CJK fit and worst-case data are reviewed on the **stress pages** instead: bare routes `/stress` (index) and `/stress/<page>` (`src/stress/<page>.tsx`), each rendering a component family in its realistic states with Chinese and English product copy, and the `break-ui` worst case under `worst=1`. Popups that position against the viewport (dialogs, sheets, menus, select lists, tooltips, toasts) are held open inside an iframe of the same page (`?only=<section>`), so several can be open at once. `shots.mjs --pages stress` shoots them all.

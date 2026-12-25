# The app's reading and Markdown helpers leave the old library

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `messaging`, `session`, `workspace`

[中文版](2026-12-25-reading-helpers.zh.md)

The code behind search in a page, code colours, the outline of a document, a reply's Markdown and hover hints no longer comes from `@prismshadow/penguin-ui`. One thing looks different: search marks its hits in the same blue in every theme, a little paler than before, with the current hit still the stronger one.

## Details

- `packages/web/src/lib` holds the helpers that draw nothing (`find-*`, `highlight/`, `reading/`, `markdown/`, `hint-text`, `esc-layers`); a library takes them from `@prismshadow/penguin-web/internal`.
- The Markdown dialect that replies and chat channels share is `@prismshadow/penguin-library-messaging/chat-markdown`.
- A reply's paced arrival is in `library/session/src/web/chat/stream`.
- The kit exports `paintFind`: a search of your own paints its hits in the colours of `useFind`, beside other searches on the page.
- The panels of a plugin built against `@prismshadow/penguin-ui` keep their code colours and their copy buttons.

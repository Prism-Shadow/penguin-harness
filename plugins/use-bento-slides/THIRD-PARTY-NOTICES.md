# Third-party notices

This plugin ships third-party material, unmodified.

## Bento Slides runtime

The MIT notice also covers the runtime's JSON Schema exported in
`workbenches/slides/bento-schema.generated.ts` by `pnpm vendor:bento`.

- File: `workbenches/slides/ui/vendor/bento-slides.runtime.txt`
- What it is: the `Bento_Slides.bento.html` release file of bento/slides 1.2.13, byte for byte
  (SHA-256 `12cbb62c3a6b70937396f9faa955708c955c0bab9ef2e6a2cabe965233bccede`), stored under a
  `.txt` name so that a server never serves it as a page of its own. The workbench reads it as
  text and runs it only inside a sandboxed frame.
- Source: https://bento.page (https://github.com/nyblnet/bento)
- Licence: MIT, © 2026 The Bento authors. The licence text is in
  `workbenches/slides/ui/vendor/LICENSE-bento.txt`, and the file's own header carries the notices
  of the libraries it embeds: reveal.js (MIT, © Hakim El Hattab and contributors); moveable,
  selecto and their modules (MIT, © Daybrush (Younkue Choi)); the Fraunces and Instrument Sans
  typefaces (SIL Open Font License 1.1), embedded as document assets in decks that use them.

## Bento agent authoring guide

- File: `skills/bento-slides/references/bento-agents.md`
- What it is: `https://bento.page/agents.md`, guide version 1.2.13, unmodified.
- Licence: MIT, © 2026 The Bento authors.

## Bento's own skill

- File: `skills/bento-slides/SKILL.md` is adapted from
  https://bento.page/skills/bento-slides/SKILL.md (MIT, © 2026 The Bento authors).

"Bento" is the name of that project. This plugin is not affiliated with or endorsed by it.

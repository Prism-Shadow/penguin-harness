# The rules about a page’s design

One file for each rule: a person reads it as a page, a program reads its head and its two examples.

- **id** says the fault and never changes: it stands at the end of a message, in an exception and in the list of what is there today.
- **checked by**: `source` (the scanner in `../src`), `drawn` (the page as a browser draws it), or a person or a model where counting can’t settle it.
- **for**: our own screens, the pages Agents build in the app, or both. A web page of a user’s own outside the app hears nothing of these: its look is its author’s.
- **level**: a `problem` is to be mended, `advice` asks for a look.
- **from** and **ruled**: the text it comes from and when the owner decided. A later ruling is written here and in that text in the same change.
- **Not when** holds the exceptions, each from a real false alarm or a ruling.
- **Bad** and **Good** are whole small pages, and the test: `plugins/agent-development/test/design-rules.test.ts` draws both.

## A new rule

1. Ask first whether a component or the stylesheet can make the fault impossible. Then no rule is needed.
2. Write the file with both examples. Add the check under the same id: in `plugins/agent-development/skills/penguin-plugin/scripts/look-design.mjs` for a drawn page.
3. Run it over sound pages, and over our own screens (`packages/ui-gallery/e2e/design-rules.spec.mjs`). It speaks to people first, `look.mjs --design`, and to Agents only once it is silent on every sound page: an Agent repairs what it is told, so a false alarm costs more than a miss.

The rules about source code are records of their own in `../src/rules`.

## What an Agent is told when its page loads

What a page made of the kit draws by hand although the kit has the part: `../src/hints.ts`. The server looks for it after it has answered the load, so nobody who opens the page waits, and it refuses nothing. Ten lines at most, fields, selects and buttons first, each with the part to write instead. Until 2026-12-25 such findings went to people only; the owner then ruled that the pages Agents write get a lint of their own.

A kind of finding is told once it is silent on pages really written with the kit. It is a false alarm when the kit has no fitting part or the line names the wrong one: one in ten at most. Held back so far: a changed size or frame of a kit part, colours, drawings, lengths off the scale, and since 2026-12-28 boxes: an area or a block of a page’s own is what gives it a face, and the hint talked Agents out of it.

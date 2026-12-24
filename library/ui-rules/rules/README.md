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

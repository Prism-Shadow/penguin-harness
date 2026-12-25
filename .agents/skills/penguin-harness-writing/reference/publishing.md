# Publishing on penguin.ooo

Use the [English](en-style.md) or [Chinese](zh-style.md) guide for each language. Read
the profile for the piece. Its format and limits take precedence over the general style
guide. The `prompt` markers delimit reference text you can read directly. Write both
languages yourself. Keep research, working drafts and review notes outside the repository.

| Piece | What to use |
| --- | --- |
| Product help | [Task page](profile-docs.md) for short guides. Long references keep their own structure. Use `title` and `description` in the `.en.md` and `.zh.md` files under `packages/docs/content/`. Register new pages in `packages/docs/src/lib/nav.ts`. |
| Technical essay | [Practice](profile-blog-practice.md). Explain the design choice, its cost and how you measured the outcome. |
| Opinion essay | [Perspectives](profile-blog-perspectives.md). Identify the author's position and support it with evidence. |
| Release post or other news | Follow the [release guide](../../penguin-harness-dev/reference/release.md) for release posts. Keep the category's own format for other news. |
| Landing copy | [Landing](profile-landing.md). Edit corresponding keys in both dictionaries. Check labels and line breaks in context. |

## Prepare a post

Follow the [blog file and media rules](../../penguin-harness-dev/reference/authoring.md)
for the English and Chinese files, frontmatter, paths and screenshots. Either language can
come first. Write from the same evidence in both. Preserve the author's intended wording,
the section order, limitations, links, version note, examples and figures. Use the actual
UI label for each locale. After drafting, read the last paragraph before each heading and
the first after it together. Repair any missing link in the argument.

For essays, plan the claim, evidence, figures and space each section needs. Respect the
profile's `Check settings`. When a section runs long, cut repeated explanations and move
tangents to the relevant reference. When a section runs short, check for a missing example
or objection. Never invent evidence to fill a budget. Where `emphasis: yes` applies, mark
one complete key sentence in the lead and each section. Put the closing `**` before the
footnote and punctuation. Quote UI labels in posts and bold them in task guides.

## Sources and figures

Keep the source for each factual claim. For a new essay, draft with fact markers and put
the evidence in `facts.md`.
These are the headings and entry formats used by the local tools.

- `## SOURCES` lists entries such as `- S1: Original title · URL`. Use stable public links.
  Check repository paths at the cited release tag. Use `private` in place of the URL for
  internal evidence and `nolink` for a public source without a URL.
- `## FACTS` lists entries such as `- F1: Claim [S1 S2]` with the primary source first.
  Record the method, version, sample, units and both endpoints for a comparison.
  Distinguish simulations and recordings from live measurements.
- `## OPINIONS` records the author's positions as `- O1: Position`. Keep exact terms and
  translated UI labels in a `## TERMS` table. Record excluded claims under `## NOT-FACTS`
  and reusable screenshots under `## EXISTING-FIGURES`.
- End factual sentences with their markers (`{F1}`) and positions with theirs (`{O1}`).
  Preserve them when translating. Under `## NOCITE`, list `- F1: reason` for background
  facts that do not need a public footnote. Never publish private sources or draft notes.

Cite measurements, quotations, external claims and first mentions of product behavior
where readers need to check them. Use numbered GFM footnotes in first-use order, before
punctuation (`claim[^1].`). Use at most one citation per paragraph. Keep citations out of
the TL;DR, captions and figures. Put definitions at the end without a sources heading.
Match sources by section across languages even when the numbers differ.

Introduce each figure in the argument. Plot only sourced values, with the same scale for
comparisons. Use a real screenshot for a product view and a diagram for a mechanism.
In a marked draft, write a fenced `figure id=<stem>` block with `alt:` and `caption:`.
Drawn figures also have an optional `title:` and a `text:` list of `- key: label` entries.
Keep each drawn file in `figures/<stem>.<lang>.html`.

Use the site's `post-figure` and `fig-svg` classes. Give the figure a matching `data-figure`,
a viewBox, `role="img"` on the SVG and an accessible title linked by `aria-labelledby`.
Prefix IDs with the slug, figure stem and language. Match all labels and the hidden
`ol.fig-steps` to the block, escape HTML, and include the caption. Use theme classes
from `packages/landing/src/styles.css`. Keep the HTML block free of blank lines.

## Verify the published text

Use only local commands from [prose.mjs](../scripts/prose.mjs) for this workflow. From the
implementation root, set `prose=.agents/skills/penguin-harness-writing/scripts/prose.mjs`.
Replace the file names below with the actual paths. Run the language checks on each file. When revising an existing page, compare the results
with the original. Fix new problems and report older ones outside the requested scope.

- For a short help page, run `node "$prose" check --profile docs --in page.en.md --pair page.zh.md`.
  For landing strings, check a scratch file of `key: text` lines with
  `node "$prose" check --profile landing --in copy.en.txt`.
- For a marked post, run `node "$prose" check --in draft.en.md --facts facts.md`.
  Add `--svg figures` for drawings. Use
  `node "$prose" strip --in draft.en.md --facts facts.md --figures-dir figures --out post.en.md`
  to produce a candidate with footnotes and inline figures. Inspect the output before
  replacing a published file. To recover an existing post, use
  `node "$prose" unstrip --in post.en.md --out-dir scratch` and verify the recovered facts.
- Run `node "$prose" check --in post.en.md --pair post.zh.md` on the finished posts.
  Include `--draft draft.en.md --facts facts.md` when using marked drafts.
  Check both languages against the sources even if the tool finds no differences.
  For a category without a profile, check its format against the owning guide.

Follow [the development checks](../../penguin-harness-dev/SKILL.md) for the changed files.
Review the built pages in both languages and themes at desktop and phone widths. Check
text wrapping, citations and return links, figures, contrast, hidden screen-reader text,
horizontal overflow and browser errors. Follow the [UI review requirements](../../penguin-harness-frontend/reference/ui-review.md)
for UI changes. Prettier skips Markdown.

After changing the profiles, patterns or script, run `node "$prose" selftest`. It uses
fixtures and a loopback stub, with no live model.

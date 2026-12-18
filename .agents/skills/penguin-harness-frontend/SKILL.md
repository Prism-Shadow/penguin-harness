---
name: penguin-harness-frontend
description: >-
  Design, implement and review PenguinHarness frontend changes in packages/web,
  library/*/src/web, Workbench pages, packages/ui, packages/ui-gallery, packages/docs
  and packages/landing. Use for product layout, shared controls, theme fit, interaction
  design and the required real-browser review before reporting a UI change.
---

# Frontend conventions

Start where the person was a moment ago. Someone opening a tool beside a conversation
may still need to read the last reply. Someone comparing two runs needs the distinguishing
values in view together. Open the nearest existing page, put real content in it and follow
one such task through to the point where the person can tell it worked. Let that experience
decide what deserves the space.

Build that path first. Use a name long enough to collide with the actions, a genuine result
and a believable interruption. Try the path again after a failed request. The draft, the
selected item and the place the person was reading are often the most valuable things on
the screen. See [finding an app and replying in context](reference/product-layout.md) for
two worked examples from Penguin.

## Control sizes

Look at the page in its actual pane. Drag the divider with the window held still. When the
useful part disappears below the fold, look for a repeated title, a frame inside a frame,
or a large gap repeated on every row. Take one away and look again. Keep the space that
tells the eye where a new group begins. If a comparison still needs scrolling back and forth,
change how the values line up. Making every label smaller leaves the same reading problem.

Trace the neighbouring control through [the shared UI package](reference/component-rules.md#start-in-the-shared-ui-package).
Reuse it. Extend shared UI first when a control lacks the behaviour you need. A toolbar's
search and actions share the [`sm` size](reference/component-rules.md#control-sizes).
The chat editor holds prose and uses `text-base`. Leave the actual size to the theme and
the reader's preference.

## Working in Penguin

Read the relevant [component conventions](reference/component-rules.md) before editing.
For a settings change, follow the [commit and draft behaviour](reference/component-rules.md#settings-controls-a-switch-commits-a-form-saves-leaving-asks)
through [explanations](reference/component-rules.md#explanatory-text-semantics-disclose-formatting-stays)
and [failure recovery](reference/component-rules.md#failures-offer-the-report). Write both
[translations](reference/component-rules.md#every-user-facing-string-is-bilingual) together.

Use [the app's imports](reference/component-rules.md#app-imports-and-styling) in the Web App
and [site components](reference/component-rules.md#landing-docs-and-gallery-chrome) on public sites.
For [Workbench frames](reference/product-layout.md#inside-a-workbench-frame) read the frame
guidance first. TSX pages have the root UI package and their own files. App helpers, UI
subpaths and Tailwind builds are outside that runtime.

Follow the existing [icons](reference/component-rules.md#icons) and
[status colours](reference/component-rules.md#status-colour-pick-a-tone-never-a-palette-class).
Check [row layout](reference/component-rules.md#a-button-keeps-its-label-on-one-line) and
[popup placement](reference/component-rules.md#popups-portal-do-not-absolutely-position)
in the tightest space the host allows.

## Motion

Follow [the motion rules](reference/component-rules.md#motion-what-opens-folds-what-resizes-moves)
for anything that opens, folds or resizes. Inspect frames during the transition in every theme
and the resting layout with reduced motion. Watch the text as the surface moves.

## Verify

Use `penguin-harness-dev` for the repo-wide contract and checks for affected packages.
For Web App changes, run the web package's typecheck and tests, check formatting, and run
the relevant Playwright suites when selectors or flows change.

**Every UI change requires [real-browser review](reference/ui-review.md) after pushing the PR.**
Inspect every screenshot at full size alongside the neighbouring page. Fix what you find,
push and repeat before reporting. Include before and after paths in the PR.

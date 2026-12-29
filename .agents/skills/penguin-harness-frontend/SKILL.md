---
name: penguin-harness-frontend
description: >-
  Design, implement and review PenguinHarness frontend changes in packages/web,
  library/*/src/web, Workbench pages, packages/ui, packages/ui-gallery, packages/docs
  and packages/landing. Use for product layout, shared controls, theme fit, interaction
  design and the required real-browser review before reporting a UI change.
---

# Frontend conventions

The Web App has two component libraries for now, `packages/ui` and `packages/kit`.
[The kit's AGENTS.md](../../../packages/kit/AGENTS.md) says which one a screen uses.

## Before designing, open a real reference in Playwright

Choose a reference by what the person came to do. For a landing page, open a live site
for the same kind of product. See what a visitor can learn and try before scrolling.
For a product screen, start with the user's working version or a real tool that does the
same job. A tool's homepage tells you little about answering a request in its queue.

[Capture and measure the reference](reference/ui-review.md#try-the-task-before-coding) at the target size. Inspect the space
inside the pane, the controls and the type in CSS pixels. Follow one task with real data
and capture what changes. Which decision does the layout make easier? In
[App Center](reference/product-layout.md#finding-an-app-beside-a-conversation), count
how many apps stay visible below the recent row when chat takes half the window.
If the reference is inaccessible, say so and use another live example of the same task.
Keep supplied constraints and estimates separate from browser measurements.

On a landing page, show the actual product doing something a visitor cares about.
Cut reassurances like “No third-party scripts or tracking” and “This demo was generated
entirely on your device” from page copy. Keep these details only when the user asks for
them or they help visitors evaluate the product.

If an inflated claim, glowing blue-purple gradient or row of generic icon cards
could introduce any product, replace it with a concrete demonstration. Compare the
[Plausible homepage](https://plausible.io/) with its [live dashboard](https://plausible.io/plausible.io).
In Playwright at 1440px on 2026-12-18, the demo link measured 58px high and the dashboard
filter 32px. At 390px the homepage actions stacked and the dashboard metrics flowed into
two columns. Borrow the decision about where to give space back, then use the active
Penguin theme for the sizes.

Build that path first. Try a long name, then interrupt a request. The draft, the selected
item and the place the person was reading may be the most valuable things on the screen.
See [replying during a stream](reference/product-layout.md#replying-while-the-answer-is-still-arriving)
and [a user's routing dashboard](reference/product-layout.md#deciding-what-needs-you-in-a-routing-dashboard).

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

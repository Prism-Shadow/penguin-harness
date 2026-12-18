# The deployment inspector that only fits when maximised

The Workbench tab already says “Deployments”. A release engineer is watching a log beside it and needs to find the failed run for the right branch. At full width, cards with a title, a branch, a timestamp, a badge and a retry button look fine. Drag the divider until two similar branches end in the same ellipsis. Now the risky part is deciding which button to press.

## Find the information that has to stay together

In this example the team recognises a run by its number and branch. Give those a common left edge. Align the status so failures are easy to scan. Keep the distinguishing end of a branch readable, even if that means wrapping or showing a second line. A detail view can hold the timestamp, author, log and full revision. Put Retry beside the run identity and the failure reason there. That also gives room to explain what will be rerun. If the job were to compare build times, the timestamps might be the last thing to move.

Choose a normal record and two confusable ones before styling the list. A row that looks tidy on “main” can make “release/payments-eu” indistinguishable from “release/payments-us”. Never require hover to tell them apart.

## Spend the space once

Suppose the embedded pane measures 320 × 480 CSS pixels. With 12px insets, a 40px heading, a 36px filter strip and a 44px footer, the list has 336px of height. A 60px card with a 12px gap shows four complete records. A 36px row with a 4px gap shows eight. Both can use **the same 14px text on a 20px line**. Try that change in the browser by disabling the repeated padding and frames. Then see if the heading or footer earns its place at all.

Across the same pane, a 72px status, a 32px pointer control and two 8px gaps leave 176px of the 296px content width for identity before any scrollbar. A single row that opens details may be a better target than a separate icon. Try a quiet secondary line at the host's smaller text size. A line explaining a failure needs reading room even when a timestamp can use a compact caption. [Primer and Geist](references.md) illustrate how those decisions differ.

Those numbers describe one specimen. Make rows grow with content, zoom and user settings. A two-line identity that prevents a mistaken retry is worth a row. On touch, allow a 44px target. When the keyboard opens in a short pane, let secondary controls scroll away before pinning so much that the focused field vanishes.

## Change the composition at the point it fails

Leave the window wide and resize just the pane. When the list and details can both keep their useful content, show them side by side. Below that point let the selected run open in place, with a way back to the same position and filter. Keep a single source of selection and draft state across both layouts. A resize must never submit the form or reset the user's work.

In this example the two groups each need 16rem and their gap needs 1rem. Query the parent whose **content box** provides that space. Account for any padding or scrollbar between the queried box and the groups. If the parent supplies a definite height, the middle track can scroll independently.

```css
.inspector {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  block-size: 100%;
  min-inline-size: 0;
  min-block-size: 0;
  box-sizing: border-box;
}
.inspector-body { min-block-size: 0; overflow: auto; }
.inspector-content { container: inspector / inline-size; }
.inspector-fields { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }
.inspector-fields > * { min-inline-size: 0; overflow-wrap: anywhere; }
@container inspector (min-width: 33rem) {
  .inspector-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
```

Nest `.inspector-fields` inside `.inspector-content` in the scrolling body. If an action group wraps, let it take its own line. Keep a genuinely two-dimensional surface like a log, table or canvas scrollable locally. Check the last record by keyboard. A sticky footer that covers it can look perfect in a screenshot of the first record.

## Inside Penguin

Follow `penguin-plugin` for packaging and imports. Open the frame beside a chat. The host already provides the tab, theme and user text setting. Preserve them. Avoid bringing in another navigation shell, font, palette or theme switch.

A plain HTML Workbench receives `/workbench-ui.css`. Inspect the body first. Its default padding can already supply the outer gutter. Start with `--wb-fg`, `--wb-muted`, `--wb-border`, `--wb-radius` and `.wb-row`. Adding a padded card around the whole view spends the same space twice.

A TSX Workbench receives the component stylesheet. Import from the root of `@prismshadow/penguin-ui`, use component size props and style named classes with `--ui-*` tokens. Check the installed declarations in `.harness/ui/` for the props the runtime accepts. Link custom CSS in the HTML. A TSX file changes the injected stylesheet for every page of that Workbench, so plain HTML `wb-*` helpers no longer apply there. Avoid bare element overrides and generated Tailwind classes. Check transparent surfaces over the real host background in each mode.

[Reopen the same run](review.md) beside the conversation, expand the Workbench and return to the split. Change the host's type setting while the detail is open. If the user has to reconstruct their place, the layout still needs work.

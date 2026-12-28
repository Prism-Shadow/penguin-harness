# Web: the compaction-threshold confirmation is no longer covered by the context panel

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `ui`
- **PR:** [#2204](https://github.com/Prism-Shadow/penguin-harness/pull/2204)

[中文版](2026-12-14-fix-context-threshold-confirm.zh.md)

Dragging the threshold cutter in the composer's context panel opens a confirmation while the panel stays open. The panel was on the `popover` layer, which paints above every dialog, so wherever the two overlapped (a 1024-wide window, a phone's bottom sheet) it covered the dialog's threshold field or its Save button, and a click there landed on the panel instead. The panel now sits on the `menu` layer, under the dialog's scrim like the rest of the page. The `menu` entry in `packages/ui/src/layers.css` names this case: a portaled panel that stays open under a dialog it opens. A new browser test, `packages/web/e2e/context-threshold.spec.mjs`, saves a dragged threshold through the part of the dialog the panel used to cover, at 1024 wide and on a phone.
